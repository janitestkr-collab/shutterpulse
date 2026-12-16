import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import {
  CHIADO_BOOTNODE_OUTAGE_WINDOW,
  SHUTTER_NETWORKS,
  SHUTTER_REVEAL_DELAY_THRESHOLD_MS,
  classifyRevealDelay,
  computeCanaryRecoveryStats,
  isChiadoBootnodeOutageStall,
} from '@shutterpulse/shared';
import type { CanaryRunRecord, EndpointProbe, PulseSnapshot, SignerBalanceSnapshot, TelemetryBundle } from '../types';
import {
  copyToClipboard,
  formatExactMs,
  formatInt,
  formatMs,
  formatPct,
  formatRelativeAge,
  formatRunwayCount,
  formatShortClock,
  formatUtcTime,
  formatXdai,
  shortHash,
} from '../lib/format';
import { getR2EvidenceUrl, type ProbeTriggerResult } from '../lib/api';
import { LatencyChart } from './LatencyChart';
import { StatusBadge } from './StatusBadge';

interface LiveSlaPulseTabProps {
  bundle: TelemetryBundle;
  loading: boolean;
  probing: boolean;
  cooldownSec: number;
  probeFeedback: ProbeTriggerResult | null;
  onRefresh: () => Promise<void>;
  onRunProbe: () => Promise<void>;
  onJumpToLedger: () => void;
}

const R2_EXPORT_FILENAME = 'shutterpulse-r2-evidence.json';
const R2_EXPORT_TIMEOUT_MS = 10_000;
const R2_HISTORY_STATES = new Set(['missing', 'empty', 'no_eligible', 'partial', 'observed']);
const R2_COMPARISON_STATES = new Set(['no_post_runs', 'no_timed_releases', 'partial', 'observed']);

type R2HistoryState = 'missing' | 'empty' | 'no_eligible' | 'partial' | 'observed';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isBoundedCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 48;
}

function isNonNegSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function validateR2EvidencePayload(raw: unknown): R2HistoryState | null {
  if (!isPlainRecord(raw)) return null;
  if ('ok' in raw) return null;
  if (
    raw.schemaVersion !== 'shutterpulse-r2-evidence-v1' ||
    raw.service !== 'shutterpulse' ||
    raw.network !== 'chiado'
  ) {
    return null;
  }

  if (!isPlainRecord(raw.history) || typeof raw.history.state !== 'string') return null;
  if (!R2_HISTORY_STATES.has(raw.history.state)) return null;

  if (!Array.isArray(raw.runs) || raw.runs.length > 48) return null;
  if (!isPlainRecord(raw.all) || !isBoundedCount(raw.all.total)) return null;
  if (raw.all.total !== raw.runs.length) return null;

  const post = raw.postRecovery;
  if (!isPlainRecord(post)) return null;
  if (
    !isBoundedCount(post.total) ||
    !isBoundedCount(post.decrypted) ||
    !isBoundedCount(post.apiMatched) ||
    !isBoundedCount(post.preKeyFailures) ||
    !isBoundedCount(post.pollStalls) ||
    !isBoundedCount(post.postKeyFailures) ||
    !isBoundedCount(post.unknown)
  ) {
    return null;
  }
  if (
    post.passRatePct !== null &&
    (typeof post.passRatePct !== 'number' ||
      !Number.isFinite(post.passRatePct) ||
      post.passRatePct < 0 ||
      post.passRatePct > 100)
  ) {
    return null;
  }

  const rel = post.release;
  if (!isPlainRecord(rel)) return null;
  if (!isBoundedCount(rel.n) || !isBoundedCount(rel.untimed) || !isBoundedCount(rel.atOrAbove30s)) {
    return null;
  }
  if (rel.n === 0) {
    if (
      rel.p50Ms !== null ||
      rel.p90Ms !== null ||
      rel.p99Ms !== null ||
      rel.medianMs !== null ||
      rel.maxMs !== null ||
      rel.atOrAbove30s !== 0
    ) {
      return null;
    }
  } else if (
    !isNonNegSafeInt(rel.p50Ms) ||
    !isNonNegSafeInt(rel.p90Ms) ||
    !isNonNegSafeInt(rel.p99Ms) ||
    !isNonNegSafeInt(rel.maxMs) ||
    typeof rel.medianMs !== 'number' ||
    !Number.isFinite(rel.medianMs) ||
    rel.medianMs < 0
  ) {
    return null;
  }

  const cmp = raw.comparison;
  if (!isPlainRecord(cmp)) return null;
  if (
    cmp.basis !== 'postRecovery.release' ||
    typeof cmp.state !== 'string' ||
    !R2_COMPARISON_STATES.has(cmp.state) ||
    !isBoundedCount(cmp.n) ||
    cmp.n !== rel.n
  ) {
    return null;
  }
  if (cmp.n === 0) {
    if (
      (cmp.state !== 'no_post_runs' && cmp.state !== 'no_timed_releases') ||
      cmp.medianDeltaMs !== null ||
      cmp.maxDeltaMs !== null
    ) {
      return null;
    }
  } else if (
    (cmp.state !== 'partial' && cmp.state !== 'observed') ||
    typeof cmp.medianDeltaMs !== 'number' ||
    !Number.isFinite(cmp.medianDeltaMs) ||
    typeof cmp.maxDeltaMs !== 'number' ||
    !Number.isSafeInteger(cmp.maxDeltaMs)
  ) {
    return null;
  }

  return raw.history.state as R2HistoryState;
}

function r2ExportStatusForState(state: R2HistoryState): string {
  switch (state) {
    case 'partial':
      return 'Download started with incomplete observations.';
    case 'no_eligible':
      return 'Download started. No eligible canaries.';
    case 'missing':
    case 'empty':
      return 'Download started. No canary history available.';
    default:
      return 'R2 evidence download started.';
  }
}

function medianOf(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function probeRouteLabel(probe: EndpointProbe): string {
  switch (probe.id) {
    case 'chiado_get_data':
      return '/api/time/get_data_for_encryption';
    case 'chiado_event_compile_valid':
      return '/api/event/compile_trigger_definition';
    case 'chiado_event_compile_b2_check':
      return '/api/event/compile_trigger_definition (invalid)';
    case 'chiado_docs_slash':
      return '/docs/';
    case 'chiado_docs_index':
      return '/docs/index.html';
    default:
      return probe.label;
  }
}

function probeFinding(
  probe: EndpointProbe,
  uptimePct: number | null,
  totalProbes: number,
  b2Confirmed?: number,
): { text: string; tone: 'ok' | 'warn' | 'err' | 'neutral' } {
  if (probe.id === 'chiado_get_data') {
    if (probe.ok) {
      return {
        text: `${formatPct(uptimePct)} (${formatInt(totalProbes)} probes)`,
        tone: 'ok',
      };
    }
    return { text: `Upstream HTTP ${probe.status_code || 'err'}`, tone: 'err' };
  }
  if (probe.id === 'chiado_event_compile_valid') {
    return probe.ok
      ? { text: 'Healthy', tone: 'ok' }
      : { text: `Upstream HTTP ${probe.status_code || 'err'}`, tone: 'err' };
  }
  if (probe.id === 'chiado_event_compile_b2_check') {
    if (!probe.ok && probe.status_code === 400) {
      return {
        text:
          b2Confirmed && b2Confirmed > 0
            ? `B2 Multi-JSON (${formatInt(b2Confirmed)}x, PR #144)`
            : 'B2 Multi-JSON active (PR #144)',
        tone: 'warn',
      };
    }
    return probe.ok ? { text: 'Clean JSON 400', tone: 'ok' } : { text: `Inconclusive (${probe.status_code})`, tone: 'warn' };
  }
  if (probe.id === 'chiado_docs_slash') {
    return probe.status_code === 404
      ? { text: 'B4 Redirect missing', tone: 'err' }
      : probe.ok
        ? { text: 'Healthy', tone: 'ok' }
        : { text: `HTTP ${probe.status_code || 'err'}`, tone: 'warn' };
  }
  if (probe.id === 'chiado_docs_index') {
    return probe.ok ? { text: 'Swagger UI served', tone: 'neutral' } : { text: `HTTP ${probe.status_code}`, tone: 'err' };
  }
  return { text: probe.note || (probe.ok ? 'OK' : 'Degraded'), tone: probe.ok ? 'ok' : 'warn' };
}

function probeBarState(snap: PulseSnapshot): 'ok' | 'warn' | 'err' {
  const getData = snap.probes.find((p) => p.id === 'chiado_get_data');
  if (!getData) return 'warn';
  if (!getData.ok || getData.status_code >= 500 || getData.status_code === 0) return 'err';
  if (getData.latency_ms > 900) return 'warn';
  return 'ok';
}

function SignerRunwayRow({
  title,
  snapshot,
  explorerAddressUrl,
  isMainnet = false,
}: {
  title: string;
  snapshot: SignerBalanceSnapshot;
  explorerAddressUrl: string;
  isMainnet?: boolean;
}) {
  const ratio =
    snapshot.balance_xdai < 0 ? 0 : Math.min(1, Math.max(0.04, snapshot.balance_xdai / 5));

  const fillTone =
    snapshot.alert_level === 'critical'
      ? 'tone-err'
      : snapshot.alert_level === 'warning'
        ? 'tone-warn'
        : isMainnet
          ? 'tone-ink'
          : 'tone-ok';

  return (
    <div className="runway-item">
      <div className="runway-head">
        <span className="runway-name">{title}</span>
        <span className="runway-figure">
          {formatXdai(snapshot.balance_xdai)} (~{formatRunwayCount(snapshot.estimated_registrations_left)} tx
          {isMainnet ? ', RPC-Only' : ''})
        </span>
      </div>

      <div
        className="runway-track"
        role="progressbar"
        aria-label={`${title} gas runway`}
        aria-valuenow={Math.round(ratio * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`runway-fill ${fillTone}`}
          style={{ '--runway-ratio': ratio.toFixed(3) } as CSSProperties}
        />
      </div>

      <div className="runway-foot">
        <a
          href={explorerAddressUrl}
          target="_blank"
          rel="noreferrer"
          className="evidence-link"
        >
          <span>{shortHash(snapshot.address, 10, 6)}</span>
          <ExternalLink size={11} aria-hidden="true" />
        </a>
        <span className="mono">
          Block #{formatInt(snapshot.block_number)} ({formatMs(snapshot.rpc_latency_ms)})
        </span>
      </div>
    </div>
  );
}

export function LiveSlaPulseTab({
  bundle,
  loading,
  probeFeedback,
  onRefresh,
  onJumpToLedger,
}: LiveSlaPulseTabProps) {
  const { overview, history, source, errorNote } = bundle;
  const { pulse, canary, sla_24h, sla_cumulative, signer_balances, known_bugs } = overview;

  const [selectedPulseIdx, setSelectedPulseIdx] = useState<number | null>(null);
  const [selectedCanaryId, setSelectedCanaryId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [r2Exporting, setR2Exporting] = useState(false);
  const [r2ExportStatus, setR2ExportStatus] = useState('');

  const r2InFlightRef = useRef(false);
  const r2AbortRef = useRef<AbortController | null>(null);
  const r2AbortReasonRef = useRef<'timeout' | 'cancel' | null>(null);
  const r2TimerRef = useRef<number | null>(null);

  const r2EvidenceUrl = getR2EvidenceUrl();
  const isOffline = !loading && source === 'fallback';
  const r2ExportDisabled = loading || isOffline || r2Exporting;
  const displayedR2ExportStatus = isOffline
    ? 'Live evidence unavailable offline.'
    : loading
      ? ''
      : r2ExportStatus;

  useEffect(() => {
    return () => {
      if (r2TimerRef.current !== null) {
        window.clearTimeout(r2TimerRef.current);
        r2TimerRef.current = null;
      }
      if (r2AbortRef.current) {
        r2AbortReasonRef.current = 'cancel';
        r2AbortRef.current.abort();
        r2AbortRef.current = null;
      }
      r2InFlightRef.current = false;
      setR2Exporting(false);
      setR2ExportStatus('');
    };
  }, [source]);

  async function runR2EvidenceExport() {
    if (r2InFlightRef.current || r2ExportDisabled) return;
    r2InFlightRef.current = true;
    r2AbortReasonRef.current = null;
    setR2Exporting(true);
    setR2ExportStatus('Preparing R2 evidence…');

    const controller = new AbortController();
    r2AbortRef.current = controller;
    r2TimerRef.current = window.setTimeout(() => {
      r2AbortReasonRef.current = 'timeout';
      controller.abort();
    }, R2_EXPORT_TIMEOUT_MS);

    try {
      const response = await fetch(r2EvidenceUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        credentials: 'omit',
        signal: controller.signal,
      });

      const contentType = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
      if (response.status !== 200 || contentType !== 'application/json') {
        throw new Error('Unexpected R2 evidence response');
      }

      const rawBytes = await response.arrayBuffer();
      const blob = new Blob([rawBytes], { type: 'application/json' });
      const rawText = await blob.text();
      const parsed: unknown = JSON.parse(rawText);
      const historyState = validateR2EvidencePayload(parsed);
      if (!historyState) {
        throw new Error('Invalid R2 evidence payload');
      }
      if (controller.signal.aborted) return;

      const objectUrl = URL.createObjectURL(blob);
      const tempAnchor = document.createElement('a');
      tempAnchor.href = objectUrl;
      tempAnchor.download = R2_EXPORT_FILENAME;
      tempAnchor.rel = 'noopener';
      tempAnchor.style.display = 'none';
      document.body.appendChild(tempAnchor);
      tempAnchor.click();
      tempAnchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);

      setR2ExportStatus(r2ExportStatusForState(historyState));
    } catch {
      if (controller.signal.aborted && r2AbortReasonRef.current === 'cancel') {
        return;
      }
      setR2ExportStatus('R2 evidence unavailable. Try again.');
    } finally {
      if (r2TimerRef.current !== null) {
        window.clearTimeout(r2TimerRef.current);
        r2TimerRef.current = null;
      }
      if (r2AbortRef.current === controller) {
        r2AbortRef.current = null;
      }
      r2InFlightRef.current = false;
      setR2Exporting(false);
    }
  }

  function handleR2ExportClick(event: MouseEvent<HTMLAnchorElement>) {
    if (r2ExportDisabled || r2InFlightRef.current) {
      event.preventDefault();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    void runR2EvidenceExport();
  }

  function handleR2ExportKeyDown(event: KeyboardEvent<HTMLAnchorElement>) {
    if (event.key === 'Enter' && (r2ExportDisabled || r2InFlightRef.current)) {
      event.preventDefault();
    }
  }

  const pulseBars = useMemo(() => history.pulse_history.slice(-60), [history.pulse_history]);
  const chronologicalCanaries = useMemo(() => [...history.canary_history], [history.canary_history]);
  const newestFirstCanaries = useMemo(
    () => [...history.canary_history].reverse(),
    [history.canary_history],
  );

  const latestVerifiedCanary = useMemo(
    () => newestFirstCanaries.find((r) => r.pass && r.tx_hash) ?? null,
    [newestFirstCanaries],
  );

  const derivedPulseStats = useMemo(() => {
    const latencies: number[] = [];
    let okLocal = 0;
    let err5xxLocal = 0;
    for (const snap of history.pulse_history) {
      const p = snap.probes.find((pr) => pr.id === 'chiado_get_data');
      if (p) {
        if (Number.isFinite(p.latency_ms)) latencies.push(p.latency_ms);
        if (p.ok) okLocal++;
        if (p.status_code >= 500 || p.status_code === 0) err5xxLocal++;
      }
    }
    const medianLatencyMs = medianOf(latencies);
    const totalProbes = sla_cumulative?.total_pulse_samples ?? sla_24h.probe_count_24h;
    const okCount = sla_cumulative?.chiado_healthy_samples ?? okLocal;
    const err5xxCount = sla_cumulative?.chiado_5xx_samples ?? err5xxLocal;
    const uptimePct = sla_cumulative?.chiado_uptime_pct ?? sla_24h.uptime_pct;

    return { totalProbes, okCount, err5xxCount, uptimePct, medianLatencyMs };
  }, [history.pulse_history, sla_cumulative, sla_24h]);

  const derivedCanaryStats = useMemo(() => {
    const passRuns = chronologicalCanaries.filter((r) => r.pass);
    const failedRuns = chronologicalCanaries.filter((r) => !r.pass);
    const keyRelease404Runs = failedRuns.filter(
      (r) =>
        r.failed_stage === 'poll_decryption_key' &&
        (r.sanitized_error ? /\b404\b/i.test(r.sanitized_error) : r.poll_attempts > 0),
    );
    const failedStageNames = Array.from(
      new Set(failedRuns.map((r) => r.failed_stage ?? 'error')),
    );
    const decryptTimes = passRuns
      .map((r) => r.local_decrypt_ms)
      .filter((v): v is number => v != null && Number.isFinite(v));
    const releaseTimes = passRuns
      .map((r) => r.key_release_delay_ms)
      .filter((v): v is number => v != null && Number.isFinite(v));

    const medianDecryptMs = medianOf(decryptTimes);
    const medianReleaseMs = medianOf(releaseTimes) ?? sla_24h.p50_key_release_ms;
    const recovery = computeCanaryRecoveryStats(chronologicalCanaries);
    const cumulativeTotal =
      sla_cumulative && sla_cumulative.total_canary_runs >= recovery.totalRuns
        ? sla_cumulative.total_canary_runs
        : recovery.totalRuns;
    const cumulativePassCount =
      sla_cumulative && sla_cumulative.total_canary_runs >= recovery.totalRuns
        ? sla_cumulative.canary_decrypted_runs
        : recovery.cumulativePassCount;
    const cumulativePassRatePct =
      cumulativeTotal > 0 ? Math.round((cumulativePassCount / cumulativeTotal) * 10_000) / 100 : null;

    return {
      passCount: passRuns.length,
      stalledCount: failedRuns.length,
      keyRelease404Count: keyRelease404Runs.length,
      otherFailedCount: failedRuns.length - keyRelease404Runs.length,
      failedStageNames,
      total: chronologicalCanaries.length,
      medianDecryptMs,
      medianReleaseMs,
      recovery,
      cumulativeTotal,
      cumulativePassCount,
      cumulativePassRatePct,
    };
  }, [chronologicalCanaries, sla_24h.p50_key_release_ms, sla_cumulative]);

  const selectedPulse: PulseSnapshot | null =
    selectedPulseIdx != null ? pulseBars[selectedPulseIdx] ?? null : null;

  const selectedCanary: CanaryRunRecord | null = useMemo(() => {
    if (selectedCanaryId) {
      return chronologicalCanaries.find((c) => c.run_id === selectedCanaryId) ?? null;
    }
    return null;
  }, [chronologicalCanaries, selectedCanaryId]);

  const activeEon = pulse?.chiado_eon ?? canary?.eon ?? 16;

  const activeBlockers = useMemo(() => {
    const items: Array<{
      id: string;
      tone: 'err' | 'warn' | 'ok';
      title: string;
      meta: string;
      href?: string;
    }> = [];

    const b1 = known_bugs.find((b) => b.id === 'B1');
    const b2 = known_bugs.find((b) => b.id === 'B2');
    const b4 = known_bugs.find((b) => b.id === 'B4');

    const keyStalledNow = Boolean(canary && !canary.pass && canary.failed_stage === 'poll_decryption_key');
    const otherCanaryFailNow = Boolean(canary && !canary.pass && canary.failed_stage !== 'poll_decryption_key');
    if (keyStalledNow || (!canary && b1?.live_detected)) {
      const has404 = Boolean(
        canary && (canary.sanitized_error ? /\b404\b/i.test(canary.sanitized_error) : canary.poll_attempts > 0),
      );
      items.push({
        id: 'B1',
        tone: 'err',
        title: has404 ? 'Chiado Eon-16 key release stall (404)' : 'Chiado Eon-16 key release stall',
        meta: canary && canary.poll_attempts > 0 ? `${canary.poll_attempts} polls` : source === 'fallback' ? 'Baseline' : 'Active',
        href: 'https://github.com/shutter-network/shutter-api/issues/69',
      });
    } else if (otherCanaryFailNow && canary) {
      items.push({
        id: 'B1',
        tone: 'err',
        title: `Canary failed at ${canary.failed_stage ?? 'execution'}`,
        meta: canary.sanitized_error ? canary.sanitized_error.slice(0, 36) : 'Check run log',
        href: 'https://github.com/shutter-network/shutter-api/issues/69',
      });
    }

    const b2Probe = pulse?.probes.find((p) => p.id === 'chiado_event_compile_b2_check');
    const b2Confirmed = sla_cumulative?.b2_confirmed_count;
    const b2Present = pulse?.malformed_400_bug_present;
    let b2Tone: 'err' | 'warn' | 'ok' = 'warn';
    let b2Meta = 'Inconclusive (Awaiting Probe)';
    if (b2Present === false) {
      b2Tone = 'ok';
      b2Meta = source === 'fallback' ? 'Resolved (Baseline)' : 'Resolved';
    } else if (b2Present === true) {
      b2Tone = 'warn';
      b2Meta =
        source === 'fallback'
          ? 'Baseline (PR #144)'
          : b2Confirmed && b2Confirmed > 0
            ? `${formatInt(b2Confirmed)}x detected (PR #144)`
            : 'Active (PR #144)';
    } else if (pulse) {
      b2Tone = 'warn';
      b2Meta =
        !b2Probe || b2Probe.status_code >= 500 || b2Probe.status_code === 0
          ? 'Inconclusive (Upstream 5xx)'
          : `Inconclusive (HTTP ${b2Probe.status_code})`;
    }
    items.push({
      id: 'B2',
      tone: b2Tone,
      title: 'HTTP 400 triple-JSON response',
      meta: b2Meta,
      href: b2?.upstream_ref.startsWith('http')
        ? b2.upstream_ref
        : 'https://github.com/shutter-network/shutter-api/pull/144',
    });

    const b4Probe = pulse?.probes.find((p) => p.id === 'chiado_docs_slash');
    const b4Present = pulse?.docs_slash_404_present;
    let b4Tone: 'err' | 'warn' | 'ok' = 'warn';
    let b4Meta = 'Inconclusive (Awaiting Probe)';
    if (b4Present === false) {
      b4Tone = 'ok';
      b4Meta = source === 'fallback' ? 'Resolved (Baseline)' : 'Resolved';
    } else if (b4Present === true) {
      b4Tone = 'err';
      b4Meta = source === 'fallback' ? 'Baseline missing' : 'Upstream missing';
    } else if (pulse) {
      b4Tone = 'warn';
      b4Meta =
        !b4Probe || b4Probe.status_code >= 500 || b4Probe.status_code === 0
          ? 'Inconclusive (Upstream 5xx)'
          : `Inconclusive (HTTP ${b4Probe.status_code})`;
    }
    items.push({
      id: 'B4',
      tone: b4Tone,
      title: 'Swagger /docs/ returns 404',
      meta: b4Meta,
      href: b4 ? `${SHUTTER_NETWORKS.chiado.docsBase}/index.html` : undefined,
    });

    return items;
  }, [canary, known_bugs, pulse, sla_cumulative, source]);

  async function handleCopyText(key: string, value: string) {
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedId(key);
      window.setTimeout(() => setCopiedId(null), 1600);
    }
  }

  return (
    <div>
      {/* 1. Hero Band (Swiss Editorial Light, No Uppercase Eyebrow) */}
      <section className="band band-tinted" aria-labelledby="pulse-hero-heading">
        <div className="container">
          <div className="hero-grid">
            <div className="hero-copy">
              <h1 id="pulse-hero-heading" className="hero-heading">
                Encryption availability vs. on-chain key release reality
              </h1>
              <div className="hero-meta-strip">
                <span>Chiado Eon {activeEon} Observatory</span>
                <span className="tabular" title={pulse ? formatUtcTime(pulse.timestamp) : undefined}>
                  Last probe {pulse ? formatRelativeAge(pulse.timestamp) : 'pending'}
                </span>
                <span className="tabular" title={canary ? formatUtcTime(canary.timestamp) : undefined}>
                  Last canary {canary ? formatRelativeAge(canary.timestamp) : 'none'}
                </span>
                {source === 'fallback' ? (
                  <StatusBadge tone="warn" label="Offline Baseline Snapshot" />
                ) : (
                  <StatusBadge tone="ok" label="Live Worker Telemetry" />
                )}
              </div>
            </div>

            <div className="hero-kpis" aria-label="Headline observatory telemetry">
              <div className="hero-kpi">
                <span className="hero-kpi-value">{formatInt(derivedPulseStats.totalProbes)}</span>
                <span className="hero-kpi-label">probes</span>
              </div>
              <div className="hero-kpi">
                <span className="hero-kpi-value">
                  {formatMs(derivedCanaryStats.medianReleaseMs)}
                </span>
                <span className="hero-kpi-label">median release</span>
              </div>
              <div className="hero-kpi">
                <span className="hero-kpi-value">
                  {formatExactMs(derivedCanaryStats.medianDecryptMs)}
                </span>
                <span className="hero-kpi-label">local decrypt</span>
              </div>
            </div>
          </div>

          {probeFeedback && (
            <div
              className={`callout ${
                probeFeedback.ok
                  ? 'callout-ok'
                  : probeFeedback.rateLimited
                    ? 'callout-warn'
                    : 'callout-err'
              }`}
              role="status"
              style={{ marginTop: '14px' }}
            >
              <div className="callout-body">{probeFeedback.message}</div>
            </div>
          )}

          {source === 'fallback' && errorNote && (
            <div className="fallback-strip" role="status">
              <span>
                Offline preview: live telemetry API unreachable, displaying archived empirical baseline.
              </span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void onRefresh()}
                disabled={loading}
              >
                <RefreshCw size={12} aria-hidden="true" />
                <span>{loading ? 'Refreshing...' : 'Retry Live'}</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 2. Vercel-Observability Stepped Telemetry & Canary-Release Chart */}
      <section className="band" aria-label="Stepped canary key release and endpoint latency chart">
        <div className="container">
          <LatencyChart
            pulseHistory={history.pulse_history}
            canaryHistory={history.canary_history}
            selectedCanaryId={selectedCanaryId}
            onSelectCanary={setSelectedCanaryId}
          />
        </div>
      </section>

      {/* 3. Dual Heartbeat Reality Comparison (Discrete Pulse Bars + Clickable Canary Blocks) */}
      <section className="band" aria-label="Dual heartbeat reality comparison">
        <div className="container">
          <div className="heartbeat-stack">
            {/* Track 1: Encryption API */}
            <div className="heartbeat-track">
              <div className="track-head">
                <div className="track-title-group">
                  <h2 className="track-title">Encryption API</h2>
                  <span className="track-endpoint">/get_data_for_encryption</span>
                </div>
                <div className="track-stats">
                  <span>
                    <strong>{formatPct(derivedPulseStats.uptimePct)}</strong> uptime
                  </span>
                  <span>
                    <strong>{formatInt(derivedPulseStats.okCount)}</strong> ok
                  </span>
                  <span>
                    <strong>{formatInt(derivedPulseStats.err5xxCount)}</strong> 5xx
                  </span>
                  <span>
                    <strong>{formatMs(derivedPulseStats.medianLatencyMs)}</strong> median
                  </span>
                </div>
              </div>

              <div className="pulse-bars" role="group" aria-label="Encryption API probe history bars">
                {pulseBars.map((snap, idx) => {
                  const state = probeBarState(snap);
                  const getData = snap.probes.find((p) => p.id === 'chiado_get_data');
                  const isSelected = selectedPulseIdx === idx;
                  const titleText = `${formatUtcTime(snap.timestamp)} | HTTP ${getData?.status_code ?? '-'} | ${formatMs(getData?.latency_ms)}`;
                  return (
                    <button
                      key={`${snap.timestamp}-${idx}`}
                      type="button"
                      className={`pulse-bar state-${state}`}
                      style={{ '--stagger': Math.min(idx, 20) } as CSSProperties}
                      aria-label={`Inspect probe ${titleText}`}
                      aria-pressed={isSelected}
                      title={titleText}
                      onClick={() => setSelectedPulseIdx((prev) => (prev === idx ? null : idx))}
                    />
                  );
                })}
              </div>

              <div className="track-axis">
                <span>
                  {pulseBars[0] ? formatRelativeAge(pulseBars[0].timestamp) : '24h ago'}
                </span>
                <span>{formatInt(derivedPulseStats.totalProbes)} probes</span>
                <span>
                  {pulseBars[pulseBars.length - 1]
                    ? `Latest (${formatShortClock(pulseBars[pulseBars.length - 1]!.timestamp)} UTC)`
                    : 'Today'}
                </span>
              </div>

              {selectedPulse && (() => {
                const getData = selectedPulse.probes.find((p) => p.id === 'chiado_get_data');
                const compile = selectedPulse.probes.find((p) => p.id === 'chiado_event_compile_valid');
                return (
                  <div className="inspector-well" role="region" aria-label="Selected probe snapshot">
                    <div className="inspector-metrics">
                      <span className="mono" style={{ color: 'var(--ink-primary)', fontWeight: 600 }}>
                        {formatUtcTime(selectedPulse.timestamp)}
                      </span>
                      <span>
                        get_data: <strong className="mono">HTTP {getData?.status_code ?? '-'}</strong> ({formatMs(getData?.latency_ms)})
                      </span>
                      <span>
                        compile: <strong className="mono">HTTP {compile?.status_code ?? '-'}</strong> ({formatMs(compile?.latency_ms)})
                      </span>
                      {selectedPulse.chiado_eon != null && (
                        <span className="mono">Eon {selectedPulse.chiado_eon}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setSelectedPulseIdx(null)}
                    >
                      Close
                    </button>
                  </div>
                );
              })()}
            </div>

            {/* Track 2: On-Chain Key Release Canaries */}
            <div className="heartbeat-track">
              <div className="track-head">
                <div className="track-title-group">
                  <h2 className="track-title">On-Chain Key Release</h2>
                  <span className="track-endpoint">Chiado Eon {activeEon} Canaries</span>
                </div>
                <div className="track-stats">
                  {derivedCanaryStats.recovery.postRecoveryTotal > 0 && (
                    <span>
                      Post-recovery{' '}
                      <strong
                        className={
                          derivedCanaryStats.recovery.postRecoveryPassRatePct === 100
                            ? 'tone-ok'
                            : 'tone-warn'
                        }
                      >
                        {formatPct(derivedCanaryStats.recovery.postRecoveryPassRatePct)}
                      </strong>{' '}
                      ({derivedCanaryStats.recovery.postRecoveryPassCount}/
                      {derivedCanaryStats.recovery.postRecoveryTotal}
                      {derivedCanaryStats.recovery.postRecoveryConsecutivePasses ===
                      derivedCanaryStats.recovery.postRecoveryTotal
                        ? ' consecutive since Dec 11'
                        : `, ${derivedCanaryStats.recovery.postRecoveryConsecutivePasses} consecutive`}
                      )
                    </span>
                  )}
                  <span>
                    Cumulative{' '}
                    <strong>{formatPct(derivedCanaryStats.cumulativePassRatePct)}</strong> (
                    {derivedCanaryStats.cumulativePassCount}/{derivedCanaryStats.cumulativeTotal})
                  </span>
                  <span>
                    24h <strong>{formatPct(sla_24h.canary_pass_rate_24h)}</strong> (
                    {sla_24h.canary_pass_count_24h}/{sla_24h.canary_runs_24h})
                  </span>
                </div>
              </div>

              {chronologicalCanaries.length > 0 ? (
                <div
                  className="canary-blocks"
                  role="group"
                  aria-label="Chiado Eon canary run status blocks"
                >
                  {chronologicalCanaries.map((run, idx) => {
                    const isSelected = selectedCanaryId === run.run_id;
                    const tip = `Run #${String(idx + 1).padStart(2, '0')} (${run.run_id}) | ${
                      run.pass
                        ? `DECRYPTED in ${formatMs(run.key_release_delay_ms)}`
                        : run.failed_stage === 'poll_decryption_key'
                          ? `STALLED at poll_decryption_key (${run.poll_attempts} polls)`
                          : `FAILED at ${run.failed_stage ?? 'unknown'}${run.sanitized_error ? ` (${run.sanitized_error})` : ''}`
                    } | Click to inspect tx`;
                    return (
                      <button
                        key={run.run_id}
                        type="button"
                        className={`canary-block ${run.pass ? 'pass' : 'fail'}`}
                        style={{ '--stagger': Math.min(idx, 12) } as CSSProperties}
                        aria-label={tip}
                        aria-pressed={isSelected}
                        title={tip}
                        onClick={() =>
                          setSelectedCanaryId((prev) => (prev === run.run_id ? null : run.run_id))
                        }
                      />
                    );
                  })}
                </div>
              ) : (
                <p style={{ fontSize: 'var(--text-xs)', color: 'var(--ink-muted)' }}>
                  No canary runs recorded yet.
                </p>
              )}

              <div className="canary-verdict-row">
                <span className={derivedCanaryStats.stalledCount > 0 ? 'verdict-err' : 'verdict-ok'}>
                  {derivedCanaryStats.stalledCount === 0
                    ? '0 failed'
                    : derivedCanaryStats.recovery.bootnodeOutageStallCount ===
                          derivedCanaryStats.stalledCount &&
                        derivedCanaryStats.keyRelease404Count === derivedCanaryStats.stalledCount
                      ? `${derivedCanaryStats.stalledCount} key-release stalled (404, Dec 7-11 bootnode outage)`
                      : derivedCanaryStats.keyRelease404Count === derivedCanaryStats.stalledCount
                        ? `${derivedCanaryStats.stalledCount} key-release stalled (404${
                            derivedCanaryStats.recovery.bootnodeOutageStallCount > 0
                              ? `, ${derivedCanaryStats.recovery.bootnodeOutageStallCount} in Dec 7-11 outage`
                              : ''
                          })`
                        : derivedCanaryStats.keyRelease404Count > 0
                          ? `${derivedCanaryStats.keyRelease404Count} stalled (404), ${derivedCanaryStats.otherFailedCount} stage failed`
                          : `${derivedCanaryStats.stalledCount} failed (${derivedCanaryStats.failedStageNames.join(', ')})`}
                </span>
                <span className="verdict-ok">
                  {derivedCanaryStats.passCount} decrypted (
                  {formatMs(derivedCanaryStats.medianReleaseMs)} release,{' '}
                  {formatExactMs(derivedCanaryStats.medianDecryptMs)} local)
                </span>
                <a
                  id="export-r2-evidence"
                  className="btn btn-sm"
                  href={r2ExportDisabled ? undefined : r2EvidenceUrl}
                  download={r2ExportDisabled ? undefined : R2_EXPORT_FILENAME}
                  role={r2ExportDisabled ? 'link' : undefined}
                  tabIndex={0}
                  aria-label="Export R2 Evidence JSON"
                  aria-describedby="r2-export-status"
                  aria-disabled={r2ExportDisabled ? 'true' : undefined}
                  aria-busy={r2Exporting ? 'true' : undefined}
                  onClick={handleR2ExportClick}
                  onKeyDown={handleR2ExportKeyDown}
                >
                  <Download size={13} aria-hidden="true" />
                  <span>Export R2 Evidence JSON</span>
                </a>
              </div>

              <div
                id="r2-export-status"
                role="status"
                aria-live="polite"
                aria-atomic="true"
              >
                {displayedR2ExportStatus}
              </div>

              <div className="track-axis">
                <span>Run #01</span>
                <span>Click any canary block or chart marker to inspect tx hash and timings</span>
                <span>
                  Latest #{String(chronologicalCanaries.length).padStart(2, '0')}
                </span>
              </div>

              {selectedCanary && (
                <div className="inspector-well" role="region" aria-label="Selected canary run details">
                  <div className="inspector-metrics">
                    <StatusBadge
                      tone={selectedCanary.pass ? 'ok' : 'err'}
                      label={
                        selectedCanary.pass
                          ? 'Decrypted'
                          : selectedCanary.failed_stage === 'poll_decryption_key'
                            ? 'Stalled (poll_decryption_key)'
                            : `Failed (${selectedCanary.failed_stage ?? 'error'})`
                      }
                    />
                    {isChiadoBootnodeOutageStall(selectedCanary) && (
                      <StatusBadge
                        tone="warn"
                        label={`${CHIADO_BOOTNODE_OUTAGE_WINDOW.shortLabel} (${CHIADO_BOOTNODE_OUTAGE_WINDOW.forumRef})`}
                      />
                    )}
                    {selectedCanary.pass &&
                      selectedCanary.key_release_delay_ms != null &&
                      classifyRevealDelay(selectedCanary.key_release_delay_ms, {
                        keyReleased: true,
                      }).exceedsThreshold && (
                        <StatusBadge tone="warn" label="Over 30s Delay Threshold" />
                      )}
                    <span className="mono" style={{ color: 'var(--ink-primary)', fontWeight: 600 }}>
                      {selectedCanary.run_id}
                    </span>
                    <span>
                      Enc <strong className="mono">{formatExactMs(selectedCanary.local_encrypt_ms)}</strong>
                    </span>
                    <span>
                      Dec <strong className="mono">{formatExactMs(selectedCanary.local_decrypt_ms)}</strong>
                    </span>
                    <span>
                      Release{' '}
                      <strong className="mono">
                        {selectedCanary.key_release_delay_ms != null
                          ? formatMs(selectedCanary.key_release_delay_ms)
                          : selectedCanary.failed_stage === 'poll_decryption_key'
                            ? `Stalled (${selectedCanary.poll_attempts} polls)`
                            : `Failed at ${selectedCanary.failed_stage ?? 'unknown'}`}
                      </strong>
                    </span>
                  </div>

                  <div className="inspector-actions">
                    {selectedCanary.tx_hash && (
                      <a
                        href={`${SHUTTER_NETWORKS.chiado.explorerTxBase}${selectedCanary.tx_hash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="evidence-link"
                      >
                        <span>Tx {shortHash(selectedCanary.tx_hash, 10, 6)}</span>
                        <ExternalLink size={12} aria-hidden="true" />
                      </a>
                    )}
                    {selectedCanary.identity && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => void handleCopyText(selectedCanary.run_id, selectedCanary.identity!)}
                      >
                        {copiedId === selectedCanary.run_id ? (
                          <Check size={12} aria-hidden="true" />
                        ) : (
                          <Copy size={12} aria-hidden="true" />
                        )}
                        <span>{copiedId === selectedCanary.run_id ? 'Copied ID' : 'Copy ID'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setSelectedCanaryId(null)}
                    >
                      Close
                    </button>
                  </div>

                  {selectedCanary.sanitized_error && (
                    <div
                      style={{
                        flexBasis: '100%',
                        color: 'var(--err-ink)',
                        fontSize: 'var(--text-xs)',
                      }}
                    >
                      {selectedCanary.sanitized_error}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 4. Lower 2-Column Hairline Split: Monitored Endpoints | Blockers & Signer Runway */}
      <section className="band-flush" aria-label="Monitored endpoints, upstream blockers, and gas runway">
        <div className="container">
          <div className="split-2-hairline">
            {/* Left Column: Monitored Chiado Endpoints (4-column hairline route table) */}
            <div className="split-col-left">
              <div>
                <h2 className="sub-heading" style={{ marginBottom: '12px' }}>
                  Monitored Chiado Endpoints
                </h2>

                {pulse && pulse.probes.length > 0 ? (
                  <div className="probe-matrix" role="list" aria-label="Latest Chiado endpoint probes">
                    <div className="probe-head-row" aria-hidden="true">
                      <span>Route</span>
                      <span>Status</span>
                      <span>Latency</span>
                      <span>Finding</span>
                    </div>
                    {pulse.probes.map((probe, idx) => {
                      const pillTone = probe.ok
                        ? 'ok'
                        : probe.status_code === 400
                          ? 'warn'
                          : 'err';
                      const finding = probeFinding(
                        probe,
                        derivedPulseStats.uptimePct,
                        derivedPulseStats.totalProbes,
                        sla_cumulative?.b2_confirmed_count,
                      );
                      return (
                        <div
                          className="probe-line"
                          role="listitem"
                          key={probe.id}
                          title={probe.url}
                          style={{ '--stagger': idx } as CSSProperties}
                        >
                          <div className="probe-name-col">
                            <span className="probe-name">{probeRouteLabel(probe)}</span>
                          </div>
                          <span className={`code-pill code-pill-${pillTone}`}>
                            {probe.status_code > 0 ? probe.status_code : 'ERR'}
                          </span>
                          <span className="probe-latency-col">{formatMs(probe.latency_ms)}</span>
                          <span className={`probe-finding tone-${finding.tone}`}>
                            {finding.text}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p style={{ color: 'var(--ink-muted)', fontSize: 'var(--text-sm)' }}>
                    No endpoint probes captured yet.
                  </p>
                )}
              </div>
            </div>

            {/* Right Column: Active Upstream Blockers + Signer Gas Runway */}
            <div className="split-col-right">
              <div className="right-pane">
                <div className="callout-head">
                  <h2 className="sub-heading">Active Upstream Blockers</h2>
                  <button type="button" className="btn btn-sm" onClick={onJumpToLedger}>
                    Open Ledger
                  </button>
                </div>

                <div className="blocker-list" role="list" aria-label="Active upstream blockers">
                  {activeBlockers.map((item, idx) => (
                    <div
                      className="blocker-row"
                      role="listitem"
                      key={item.id}
                      style={{ '--stagger': idx } as CSSProperties}
                    >
                      <div className="blocker-main">
                        <span className={`code-pill code-pill-${item.tone}`}>{item.id}</span>
                        <span className="blocker-title">{item.title}</span>
                      </div>
                      {item.href ? (
                        <a
                          href={item.href}
                          target="_blank"
                          rel="noreferrer"
                          className="blocker-meta"
                        >
                          {item.meta}
                        </a>
                      ) : (
                        <span className="blocker-meta">{item.meta}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="right-pane">
                <h2 className="sub-heading">Signer Gas Runway (RPC-Only)</h2>

                {signer_balances ? (
                  <div className="runway-list">
                    <SignerRunwayRow
                      title="Chiado Signer"
                      snapshot={signer_balances.chiado}
                      explorerAddressUrl={`https://gnosis-chiado.blockscout.com/address/${signer_balances.chiado.address}`}
                    />
                    <SignerRunwayRow
                      title="Gnosis Mainnet"
                      snapshot={signer_balances.mainnet}
                      explorerAddressUrl={`https://gnosis.blockscout.com/address/${signer_balances.mainnet.address}`}
                      isMainnet
                    />
                  </div>
                ) : (
                  <p style={{ color: 'var(--ink-muted)', fontSize: 'var(--text-sm)' }}>
                    No RPC balance snapshot yet. Click Run Live Probe to query public RPCs.
                  </p>
                )}

                {latestVerifiedCanary?.tx_hash && (
                  <div className="latest-proof-strip">
                    <span className="latest-proof-label">Latest Verified Canary Proof</span>
                    <div className="latest-proof-row">
                      <a
                        href={`${SHUTTER_NETWORKS.chiado.explorerTxBase}${latestVerifiedCanary.tx_hash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="evidence-link"
                      >
                        <span>{shortHash(latestVerifiedCanary.tx_hash, 12, 8)}</span>
                        <ExternalLink size={11} aria-hidden="true" />
                      </a>
                      <StatusBadge tone="ok" label="Plaintext Match" icon="check" />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Collapsible Full Canary Runs Table */}
      <section className="band-last" aria-labelledby="canary-runs-heading">
        <div className="container">
          <details className="swiss-disclosure">
            <summary>
              <span id="canary-runs-heading">
                Full Canary Runs ({newestFirstCanaries.length})
              </span>
              <span className="swiss-disclosure-meta" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                <span>Hourly pure-JS E2E telemetry (keyper IPs redacted)</span>
                <ChevronDown size={15} aria-hidden="true" />
              </span>
            </summary>

            <div className="swiss-disclosure-body">
              {newestFirstCanaries.length === 0 ? (
                <p style={{ color: 'var(--ink-muted)', fontSize: 'var(--text-sm)' }}>
                  No canary runs recorded yet.
                </p>
              ) : (
                <div className="table-region" tabIndex={0} role="region" aria-labelledby="canary-runs-heading">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Run / Timestamp</th>
                        <th>Status</th>
                        <th>Failed Stage</th>
                        <th>Register / Crypto</th>
                        <th>Key Release</th>
                        <th>On-Chain Tx</th>
                        <th>Sanitized Diagnostic</th>
                      </tr>
                    </thead>
                    <tbody>
                      {newestFirstCanaries.map((run) => (
                        <tr key={run.run_id}>
                          <td data-label="Run / Timestamp">
                            <div className="mono" style={{ color: 'var(--ink-primary)', fontWeight: 500, whiteSpace: 'nowrap' }}>
                              {run.run_id}
                            </div>
                            <div className="tabular" style={{ fontSize: 'var(--text-xs)', color: 'var(--ink-muted)', whiteSpace: 'nowrap' }}>
                              {formatUtcTime(run.timestamp)}
                            </div>
                          </td>
                          <td data-label="Status">
                            <StatusBadge
                              tone={run.pass ? 'ok' : 'err'}
                              label={run.pass ? 'PASS' : 'FAIL'}
                              icon={run.pass ? 'check' : 'err'}
                            />
                          </td>
                          <td data-label="Failed Stage">
                            {run.failed_stage ? (
                              <code className="mono" style={{ color: 'var(--err-ink)', fontSize: 'var(--text-xs)' }}>
                                {run.failed_stage}
                              </code>
                            ) : (
                              <span style={{ color: 'var(--ok-ink)' }}>None (all 6 stages)</span>
                            )}
                          </td>
                          <td data-label="Register / Crypto" className="tabular">
                            <div>Reg: {formatMs(run.register_latency_ms)}</div>
                            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--ink-muted)' }}>
                              Enc: {formatExactMs(run.local_encrypt_ms)}
                              {run.local_decrypt_ms != null ? `, Dec: ${formatExactMs(run.local_decrypt_ms)}` : ''}
                            </div>
                          </td>
                          <td data-label="Key Release" className="tabular">
                            {run.key_release_delay_ms != null ? (
                              <span
                                style={{
                                  color:
                                    run.key_release_delay_ms >= SHUTTER_REVEAL_DELAY_THRESHOLD_MS
                                      ? 'var(--warn-ink)'
                                      : 'var(--ok-ink)',
                                  fontWeight: 600,
                                }}
                              >
                                +{formatMs(run.key_release_delay_ms)}
                                {run.key_release_delay_ms >= SHUTTER_REVEAL_DELAY_THRESHOLD_MS
                                  ? ' (30s+)'
                                  : ''}
                              </span>
                            ) : run.failed_stage === 'poll_decryption_key' ? (
                              <span style={{ color: 'var(--err-ink)', fontWeight: 600 }}>
                                Stalled ({run.poll_attempts} polls)
                              </span>
                            ) : run.failed_stage === 'decrypt' || run.failed_stage === 'verify_plaintext' ? (
                              <span style={{ color: 'var(--warn-ink)', fontWeight: 600 }}>
                                Key received ({run.failed_stage} failed)
                              </span>
                            ) : (
                              <span style={{ color: 'var(--err-ink)', fontWeight: 600 }}>
                                Not reached ({run.failed_stage ?? 'failed'})
                              </span>
                            )}
                          </td>
                          <td data-label="On-Chain Tx">
                            {run.tx_hash ? (
                              <a
                                href={`${SHUTTER_NETWORKS.chiado.explorerTxBase}${run.tx_hash}`}
                                target="_blank"
                                rel="noreferrer"
                                className="evidence-link"
                                style={{ whiteSpace: 'nowrap' }}
                              >
                                <span>{shortHash(run.tx_hash, 10, 6)}</span>
                                <ExternalLink size={12} aria-hidden="true" />
                              </a>
                            ) : (
                              '-'
                            )}
                          </td>
                          <td data-label="Sanitized Diagnostic" style={{ maxWidth: '340px' }}>
                            {isChiadoBootnodeOutageStall(run) && (
                              <div className="tone-warn" style={{ fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '2px' }}>
                                Confirmed {CHIADO_BOOTNODE_OUTAGE_WINDOW.label} ({CHIADO_BOOTNODE_OUTAGE_WINDOW.forumRef})
                              </div>
                            )}
                            {run.sanitized_error ? (
                              <span style={{ color: 'var(--ink-secondary)', overflowWrap: 'anywhere' }}>
                                {run.sanitized_error}
                              </span>
                            ) : (
                              <span style={{ color: 'var(--ok-ink)' }}>
                                Plaintext and API decrypt_commitment verified
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </details>
        </div>
      </section>
    </div>
  );
}
