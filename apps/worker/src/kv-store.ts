import {
  KNOWN_UPSTREAM_BUGS,
  sanitizeErrorText,
  type CanaryRunRecord,
  type IncidentRecord,
  type IncidentSubsystem,
  type KnownBugRecord,
  type PulseSnapshot,
  type ServiceStatus,
  type SlaSummary24h,
} from '@shutterpulse/shared';
import type { KVNamespace } from './env.js';

export const KV_KEYS = {
  PULSE_LATEST: 'pulse:latest',
  PULSE_HISTORY: 'pulse:history:24h',
  CANARY_LATEST: 'canary:latest',
  CANARY_HISTORY: 'canary:history:48',
  INCIDENTS_LOG: 'incidents:log',
  PROBE_COOLDOWN: 'probe:cooldown',
} as const;

export const MAX_PULSE_HISTORY = 96;
export const MAX_CANARY_HISTORY = 48;
export const MAX_INCIDENTS = 50;
export const PROBE_COOLDOWN_MS = 60_000;

function appendRingBuffer<T>(items: T[], next: T, maxLen: number): T[] {
  const combined = [...items, next];
  if (combined.length <= maxLen) return combined;
  return combined.slice(combined.length - maxLen);
}

export async function readPulseLatest(kv: KVNamespace): Promise<PulseSnapshot | null> {
  return kv.get<PulseSnapshot>(KV_KEYS.PULSE_LATEST, 'json');
}

export async function readPulseHistory(kv: KVNamespace): Promise<PulseSnapshot[]> {
  const data = await kv.get<PulseSnapshot[]>(KV_KEYS.PULSE_HISTORY, 'json');
  return Array.isArray(data) ? data : [];
}

export async function readCanaryLatest(kv: KVNamespace): Promise<CanaryRunRecord | null> {
  return kv.get<CanaryRunRecord>(KV_KEYS.CANARY_LATEST, 'json');
}

export async function readCanaryHistory(kv: KVNamespace): Promise<CanaryRunRecord[]> {
  const data = await kv.get<CanaryRunRecord[]>(KV_KEYS.CANARY_HISTORY, 'json');
  return Array.isArray(data) ? data : [];
}

export async function readIncidents(kv: KVNamespace): Promise<IncidentRecord[]> {
  const data = await kv.get<IncidentRecord[]>(KV_KEYS.INCIDENTS_LOG, 'json');
  return Array.isArray(data) ? data : [];
}

interface IncidentTransitionSpec {
  subsystem: IncidentSubsystem;
  failing: boolean;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  summary: string;
  timestamp: string;
  evidence?: IncidentRecord['evidence'];
}

function applyIncidentTransition(
  incidents: IncidentRecord[],
  spec: IncidentTransitionSpec,
): { next: IncidentRecord[]; changed: boolean } {
  const next = incidents.map((i) => ({ ...i }));
  const openIdx = next.findIndex((i) => i.subsystem === spec.subsystem && i.status === 'open');

  if (spec.failing) {
    if (openIdx >= 0) {
      // Already open — do NOT duplicate or waste a KV write!
      return { next, changed: false };
    }
    const cleanSummary = sanitizeErrorText(spec.summary) ?? spec.title;
    const record: IncidentRecord = {
      id: `inc_${spec.subsystem}_${Date.parse(spec.timestamp) || Date.now()}`,
      title: spec.title,
      subsystem: spec.subsystem,
      severity: spec.severity,
      status: 'open',
      opened_at: spec.timestamp,
      resolved_at: null,
      summary: cleanSummary,
      evidence: spec.evidence,
    };
    const updated = [record, ...next].slice(0, MAX_INCIDENTS);
    return { next: updated, changed: true };
  } else {
    if (openIdx < 0) {
      return { next, changed: false };
    }
    const current = next[openIdx]!;
    current.status = 'resolved';
    current.resolved_at = spec.timestamp;
    return { next, changed: true };
  }
}

export async function savePulseSnapshot(
  kv: KVNamespace,
  snapshot: PulseSnapshot,
): Promise<{ incidentChanged: boolean }> {
  const [history, incidents] = await Promise.all([readPulseHistory(kv), readIncidents(kv)]);
  const updatedHistory = appendRingBuffer(history, snapshot, MAX_PULSE_HISTORY);

  const getData = snapshot.probes.find((p) => p.id === 'chiado_get_data');
  const compileValid = snapshot.probes.find((p) => p.id === 'chiado_event_compile_valid');
  const chiadoBal = snapshot.signer_balances.chiado;
  const mainnetBal = snapshot.signer_balances.mainnet;
  const signerLow =
    (chiadoBal.balance_xdai >= 0 && chiadoBal.alert_level !== 'healthy') ||
    (mainnetBal.balance_xdai >= 0 && mainnetBal.alert_level !== 'healthy');
  const signerCritical =
    (chiadoBal.balance_xdai >= 0 && chiadoBal.alert_level === 'critical') ||
    (mainnetBal.balance_xdai >= 0 && mainnetBal.alert_level === 'critical');

  let currentIncidents = incidents;
  let incidentChanged = false;

  const transitions: IncidentTransitionSpec[] = [
    {
      subsystem: 'chiado-api',
      failing: !getData || !getData.ok,
      severity: 'critical',
      title: 'Chiado Shutter API /time/get_data_for_encryption Unhealthy',
      summary:
        getData?.note ?? `Chiado get_data_for_encryption returned HTTP ${getData?.status_code ?? 0}`,
      timestamp: snapshot.timestamp,
      evidence: { status_code: getData?.status_code },
    },
    {
      subsystem: 'event-compiler',
      failing: Boolean(compileValid && !compileValid.ok),
      severity: 'warning',
      title: 'Chiado Event Trigger Compiler Probe Failing',
      summary:
        compileValid?.note ??
        `Event compile_trigger_definition returned HTTP ${compileValid?.status_code ?? 0}`,
      timestamp: snapshot.timestamp,
      evidence: { status_code: compileValid?.status_code },
    },
    {
      subsystem: 'signer-balance',
      failing: signerLow,
      severity: signerCritical ? 'critical' : 'warning',
      title: 'Shutter API Signer xDAI Runway Low',
      summary: `Chiado signer: ${chiadoBal.balance_xdai.toFixed(4)} xDAI (${chiadoBal.alert_level}); Mainnet signer: ${mainnetBal.balance_xdai.toFixed(4)} xDAI (${mainnetBal.alert_level})`,
      timestamp: snapshot.timestamp,
    },
  ];

  for (const spec of transitions) {
    const res = applyIncidentTransition(currentIncidents, spec);
    if (res.changed) {
      currentIncidents = res.next;
      incidentChanged = true;
    }
  }

  const writes: Promise<void>[] = [
    kv.put(KV_KEYS.PULSE_LATEST, JSON.stringify(snapshot)),
    kv.put(KV_KEYS.PULSE_HISTORY, JSON.stringify(updatedHistory)),
  ];
  if (incidentChanged) {
    writes.push(kv.put(KV_KEYS.INCIDENTS_LOG, JSON.stringify(currentIncidents)));
  }
  await Promise.all(writes);
  return { incidentChanged };
}

export async function saveCanaryRun(
  kv: KVNamespace,
  rawRecord: CanaryRunRecord,
): Promise<{ stored: CanaryRunRecord; incidentChanged: boolean }> {
  // Defense-in-depth IP/error sanitization before KV persistence
  const record: CanaryRunRecord = {
    ...rawRecord,
    sanitized_error: sanitizeErrorText(rawRecord.sanitized_error),
  };

  const [history, incidents] = await Promise.all([readCanaryHistory(kv), readIncidents(kv)]);
  const updatedHistory = appendRingBuffer(history, record, MAX_CANARY_HISTORY);

  const transition = applyIncidentTransition(incidents, {
    subsystem: 'chiado-key-release',
    failing: !record.pass,
    severity: 'critical',
    title:
      record.failed_stage === 'poll_decryption_key'
        ? 'Chiado E2E Key Release Stall Detected by Canary'
        : `Chiado E2E Canary Failed at ${record.failed_stage ?? 'unknown'}`,
    summary:
      record.sanitized_error ??
      `Canary ${record.run_id} failed at stage "${record.failed_stage ?? 'unknown'}" (polls=${record.poll_attempts}, 5xx=${record.http_5xx_seen})`,
    timestamp: record.timestamp,
    evidence: {
      tx_hash: record.tx_hash ?? undefined,
      identity: record.identity ?? undefined,
    },
  });

  const writes: Promise<void>[] = [
    kv.put(KV_KEYS.CANARY_LATEST, JSON.stringify(record)),
    kv.put(KV_KEYS.CANARY_HISTORY, JSON.stringify(updatedHistory)),
  ];
  if (transition.changed) {
    writes.push(kv.put(KV_KEYS.INCIDENTS_LOG, JSON.stringify(transition.next)));
  }
  await Promise.all(writes);
  return { stored: record, incidentChanged: transition.changed };
}

export async function checkAndAcquireProbeCooldown(
  kv: KVNamespace,
  nowMs = Date.now(),
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const existing = await kv.get<{ last_triggered_ms?: number }>(KV_KEYS.PROBE_COOLDOWN, 'json');
  const lastMs = existing?.last_triggered_ms ?? 0;
  const elapsed = nowMs - lastMs;
  if (lastMs > 0 && elapsed < PROBE_COOLDOWN_MS) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((PROBE_COOLDOWN_MS - elapsed) / 1000)),
    };
  }
  await kv.put(
    KV_KEYS.PROBE_COOLDOWN,
    JSON.stringify({ last_triggered_ms: nowMs }),
    { expirationTtl: 120 },
  );
  return { allowed: true, retryAfterSec: 0 };
}

function percentile(values: number[], pct: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]!);
}

export function computeSla24h(
  pulseHistory: PulseSnapshot[],
  canaryHistory: CanaryRunRecord[],
  nowMs = Date.now(),
): SlaSummary24h {
  const cutoffMs = nowMs - 24 * 60 * 60 * 1000;

  const recentPulses = pulseHistory.filter((p) => {
    const t = Date.parse(p.timestamp);
    return Number.isFinite(t) && t >= cutoffMs;
  });
  const recentCanaries = canaryHistory.filter((c) => {
    const t = Date.parse(c.timestamp);
    return Number.isFinite(t) && t >= cutoffMs;
  });

  const okPulses = recentPulses.filter((p) => {
    const core = p.probes.find((pr) => pr.id === 'chiado_get_data');
    return core ? core.ok : p.overall_status !== 'outage';
  }).length;

  const uptimePct =
    recentPulses.length > 0 ? Number(((okPulses / recentPulses.length) * 100).toFixed(2)) : null;

  const registerLatencies = recentCanaries
    .map((c) => c.register_latency_ms)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  const keyReleaseDelays = recentCanaries
    .map((c) => c.key_release_delay_ms)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  const passCount = recentCanaries.filter((c) => c.pass).length;
  const passRate =
    recentCanaries.length > 0
      ? Number(((passCount / recentCanaries.length) * 100).toFixed(2))
      : null;

  return {
    uptime_pct: uptimePct,
    probe_count_24h: recentPulses.length,
    p50_register_ms: percentile(registerLatencies, 50),
    p95_register_ms: percentile(registerLatencies, 95),
    p50_key_release_ms: percentile(keyReleaseDelays, 50),
    p95_key_release_ms: percentile(keyReleaseDelays, 95),
    canary_runs_24h: recentCanaries.length,
    canary_pass_count_24h: passCount,
    canary_pass_rate_24h: passRate,
  };
}

export function deriveEffectiveStatus(
  pulse: PulseSnapshot | null,
  canary: CanaryRunRecord | null,
): ServiceStatus {
  const pulseStatus: ServiceStatus = pulse?.overall_status ?? 'unknown';
  if (pulseStatus === 'outage') return 'outage';
  if (canary && !canary.pass) {
    return 'degraded';
  }
  if (pulseStatus === 'unknown' && canary?.pass) {
    return 'operational';
  }
  return pulseStatus;
}

export function buildKnownBugsLedger(
  pulse: PulseSnapshot | null,
  canary: CanaryRunRecord | null,
): KnownBugRecord[] {
  return KNOWN_UPSTREAM_BUGS.map((bug) => {
    if (bug.id === 'B1') {
      return {
        ...bug,
        live_detected: canary ? !canary.pass : null,
        status: canary ? (canary.pass ? 'mitigated' : 'active') : bug.status,
      };
    }
    if (bug.id === 'B2') {
      return {
        ...bug,
        live_detected: pulse ? pulse.malformed_400_bug_present : null,
      };
    }
    if (bug.id === 'B4') {
      return {
        ...bug,
        live_detected: pulse ? pulse.docs_slash_404_present : null,
      };
    }
    return { ...bug };
  });
}
