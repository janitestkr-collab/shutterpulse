import {
  SHUTTER_NETWORKS,
  parseShutterApiError,
  sanitizeErrorText,
  validateEventTrigger,
} from '@shutterpulse/shared';
import type {
  ApiResponse,
  CanaryRunRecord,
  EventPreflightRequestBody,
  EventPreflightResponseData,
  HistoryResponseData,
  IncidentsResponseData,
  OverviewResponseData,
  ProbeNowResponseData,
  SlaExportDataset,
  TelemetryBundle,
} from '../types';
import { buildEmpiricalFallbackData } from './fixtures';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export function getSlaExportUrl(format: 'csv' | 'json'): string {
  return `${API_BASE}/api/export/sla?format=${format}`;
}

export function getR2EvidenceUrl(): string {
  return `${API_BASE}/api/report/r2-evidence.json`;
}

async function fetchApiJson<T>(path: string, init?: RequestInit): Promise<ApiResponse<T>> {
  const resp = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  const text = await resp.text();
  let parsed: ApiResponse<T> | null = null;
  try {
    parsed = JSON.parse(text) as ApiResponse<T>;
  } catch {
    throw new Error(`API ${path} returned non-JSON HTTP ${resp.status}`);
  }
  if (!parsed || typeof parsed !== 'object' || typeof parsed.ok !== 'boolean') {
    throw new Error(`API ${path} returned unexpected envelope (HTTP ${resp.status})`);
  }
  return parsed;
}

function mergeCanaryHistories(
  ...lists: Array<readonly CanaryRunRecord[] | null | undefined>
): CanaryRunRecord[] {
  const byId = new Map<string, CanaryRunRecord>();
  for (const list of lists) {
    if (!list) continue;
    for (const run of list) {
      if (run && typeof run.run_id === 'string') {
        byId.set(run.run_id, run);
      }
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
  );
}

export async function loadTelemetryBundle(): Promise<TelemetryBundle> {
  try {
    const [overviewRes, historyRes, incidentsRes, slaExport] = await Promise.all([
      fetchApiJson<OverviewResponseData>('/api/overview'),
      fetchApiJson<HistoryResponseData>('/api/history?hours=24'),
      fetchApiJson<IncidentsResponseData>('/api/incidents'),
      fetch(`${API_BASE}/api/export/sla?format=json`, {
        headers: { Accept: 'application/json' },
      })
        .then(async (resp) => {
          if (!resp.ok) return null;
          const parsed = (await resp.json()) as Partial<SlaExportDataset>;
          return Array.isArray(parsed?.recentCanaries) ? parsed : null;
        })
        .catch(() => null),
    ]);

    if (!overviewRes.ok) throw new Error(overviewRes.error.message);
    if (!historyRes.ok) throw new Error(historyRes.error.message);
    if (!incidentsRes.ok) throw new Error(incidentsRes.error.message);

    const mergedCanaries = mergeCanaryHistories(
      slaExport?.recentCanaries,
      historyRes.data.canary_history,
      overviewRes.data.canary ? [overviewRes.data.canary] : null,
    );

    return {
      source: 'live',
      generatedAt: overviewRes.generated_at,
      overview: overviewRes.data,
      history: {
        ...historyRes.data,
        canary_history: mergedCanaries,
      },
      incidents: incidentsRes.data,
      errorNote: null,
    };
  } catch (err) {
    const fallback = buildEmpiricalFallbackData();
    return {
      source: 'fallback',
      generatedAt: new Date().toISOString(),
      overview: fallback.overview,
      history: fallback.history,
      incidents: fallback.incidents,
      errorNote:
        sanitizeErrorText(err instanceof Error ? err.message : String(err)) ??
        'Live telemetry API unavailable; displaying archived empirical baseline.',
    };
  }
}

export interface ProbeTriggerResult {
  ok: boolean;
  rateLimited: boolean;
  retryAfterSec: number;
  data?: ProbeNowResponseData;
  message: string;
}

export async function triggerLightweightProbe(): Promise<ProbeTriggerResult> {
  try {
    const resp = await fetch(`${API_BASE}/api/probe/now`, {
      method: 'POST',
      headers: { Accept: 'application/json' },
    });
    const text = await resp.text();
    let json: ApiResponse<ProbeNowResponseData> | null = null;
    try {
      json = JSON.parse(text) as ApiResponse<ProbeNowResponseData>;
    } catch {
      return {
        ok: false,
        rateLimited: false,
        retryAfterSec: 0,
        message: `Live probe endpoint unavailable (HTTP ${resp.status}). Retry shortly or open the live ShutterPulse Worker URL.`,
      };
    }

    if (json.ok) {
      return {
        ok: true,
        rateLimited: false,
        retryAfterSec: 0,
        data: json.data,
        message: `Live probe completed (${json.data.snapshot.probes.length} endpoints + dual RPC signer balances).`,
      };
    }

    if (resp.status === 429 || json.error.code === 'PROBE_COOLDOWN_ACTIVE') {
      const details = json.error.details as { retry_after_sec?: number } | undefined;
      const retryAfter = Number(details?.retry_after_sec ?? resp.headers.get('Retry-After') ?? 60);
      return {
        ok: false,
        rateLimited: true,
        retryAfterSec: Number.isFinite(retryAfter) && retryAfter > 0 ? Math.ceil(retryAfter) : 60,
        message: json.error.message,
      };
    }

    return {
      ok: false,
      rateLimited: false,
      retryAfterSec: 0,
      message: json.error.message || `Probe failed (HTTP ${resp.status}).`,
    };
  } catch (err) {
    return {
      ok: false,
      rateLimited: false,
      retryAfterSec: 0,
      message:
        sanitizeErrorText(err instanceof Error ? err.message : String(err)) ??
        'Could not reach /api/probe/now.',
    };
  }
}

/**
 * Calls Worker POST /api/event/preflight (which validates + optionally compiles on live Chiado
 * using B2-safe multi-JSON parsing). Falls back cleanly to direct browser validation + Chiado compile
 * if running without the Worker API mounted.
 */
export async function callEventPreflight(
  payload: EventPreflightRequestBody,
): Promise<{ via: 'worker' | 'direct-chiado'; data: EventPreflightResponseData }> {
  try {
    const res = await fetchApiJson<EventPreflightResponseData>('/api/event/preflight', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      return { via: 'worker', data: res.data };
    }
  } catch {
    // Fall back to local validator + direct Chiado Staging API
  }

  const validation = validateEventTrigger(payload);
  if (!payload.compile) {
    return {
      via: 'direct-chiado',
      data: { validation, compile_result: null },
    };
  }

  const useAutoFixed = Boolean(payload.useAutoFixed && validation.fixedPayload);
  const bodyToSend = useAutoFixed
    ? validation.fixedPayload
    : {
        contract: payload.contract,
        eventSig: payload.eventSig,
        arguments: payload.arguments ?? [],
      };

  const started = performance.now();
  try {
    const resp = await fetch(`${SHUTTER_NETWORKS.chiado.apiBase}/event/compile_trigger_definition`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyToSend),
    });
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const rawText = await resp.text();

    if (resp.ok) {
      try {
        const parsed = JSON.parse(rawText) as { trigger_definition?: string };
        const td = typeof parsed.trigger_definition === 'string' ? parsed.trigger_definition : null;
        return {
          via: 'direct-chiado',
          data: {
            validation,
            compile_result: {
              attempted: true,
              network: 'chiado',
              used_auto_fixed: useAutoFixed,
              ok: Boolean(td && td.startsWith('0x')),
              status_code: resp.status,
              latency_ms: latencyMs,
              trigger_definition: td,
              parsed_error: td ? null : parseShutterApiError(rawText, resp.status),
            },
          },
        };
      } catch {
        return {
          via: 'direct-chiado',
          data: {
            validation,
            compile_result: {
              attempted: true,
              network: 'chiado',
              used_auto_fixed: useAutoFixed,
              ok: false,
              status_code: resp.status,
              latency_ms: latencyMs,
              trigger_definition: null,
              parsed_error: parseShutterApiError(rawText, resp.status),
            },
          },
        };
      }
    }

    return {
      via: 'direct-chiado',
      data: {
        validation,
        compile_result: {
          attempted: true,
          network: 'chiado',
          used_auto_fixed: useAutoFixed,
          ok: false,
          status_code: resp.status,
          latency_ms: latencyMs,
          trigger_definition: null,
          parsed_error: parseShutterApiError(rawText, resp.status),
        },
      },
    };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const clean =
      sanitizeErrorText(err instanceof Error ? err.message : String(err)) ?? 'Network or CORS error';
    return {
      via: 'direct-chiado',
      data: {
        validation,
        compile_result: {
          attempted: true,
          network: 'chiado',
          used_auto_fixed: useAutoFixed,
          ok: false,
          status_code: 0,
          latency_ms: latencyMs,
          trigger_definition: null,
          parsed_error: {
            status_code: 0,
            is_malformed_multi_json: false,
            chunk_count: 0,
            chunks: [],
            messages: [clean],
            raw_excerpt: clean,
          },
        },
      },
    };
  }
}

// --- Direct Browser Chiado Staging API calls for Tab 2 BLS12-381 Workbench ---

export interface ChiadoEncryptionData {
  eon: number;
  identity: string;
  identity_prefix: string;
  eon_key: string;
  epoch_id?: string;
}

export interface ChiadoRegisterResult {
  eon: number;
  identity: string;
  identity_prefix: string;
  eon_key: string;
  tx_hash: string;
}

export interface ChiadoDecryptionKeyResult {
  found: boolean;
  status_code: number;
  decryption_key: string | null;
  identity: string;
  message: string;
}

export async function fetchChiadoEncryptionData(identityPrefix: string): Promise<ChiadoEncryptionData> {
  const cfg = SHUTTER_NETWORKS.chiado;
  const url = `${cfg.apiBase}/time/get_data_for_encryption?address=${cfg.signerAddress}&identityPrefix=${encodeURIComponent(identityPrefix)}`;
  const resp = await fetch(url, { method: 'GET' });
  const text = await resp.text();
  if (!resp.ok) {
    const parsed = parseShutterApiError(text, resp.status);
    throw new Error(parsed.messages[0] || `HTTP ${resp.status} from get_data_for_encryption`);
  }
  const json = JSON.parse(text) as { message?: ChiadoEncryptionData };
  if (!json.message?.eon_key || !json.message?.identity) {
    throw new Error('Missing eon_key or identity in Chiado response.');
  }
  return json.message;
}

export async function registerChiadoIdentity(
  decryptionTimestamp: number,
  identityPrefix: string,
): Promise<ChiadoRegisterResult> {
  const cfg = SHUTTER_NETWORKS.chiado;
  const resp = await fetch(`${cfg.apiBase}/time/register_identity`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decryptionTimestamp, identityPrefix }),
  });
  const text = await resp.text();
  if (!resp.ok) {
    const parsed = parseShutterApiError(text, resp.status);
    throw new Error(parsed.messages[0] || `HTTP ${resp.status} from register_identity`);
  }
  const json = JSON.parse(text) as { message?: ChiadoRegisterResult };
  if (!json.message?.tx_hash) {
    throw new Error('Missing tx_hash in Chiado register_identity response.');
  }
  return json.message;
}

export async function fetchChiadoDecryptionKey(identity: string): Promise<ChiadoDecryptionKeyResult> {
  const cfg = SHUTTER_NETWORKS.chiado;
  const resp = await fetch(
    `${cfg.apiBase}/time/get_decryption_key?identity=${encodeURIComponent(identity)}`,
    { method: 'GET' },
  );
  const text = await resp.text();
  if (resp.ok) {
    try {
      const json = JSON.parse(text) as { message?: { decryption_key?: string } };
      const key = json.message?.decryption_key ?? null;
      if (key) {
        return {
          found: true,
          status_code: resp.status,
          decryption_key: key,
          identity,
          message: 'Decryption key released by Chiado keypers.',
        };
      }
    } catch {
      // fall through
    }
  }
  const parsed = parseShutterApiError(text, resp.status);
  return {
    found: false,
    status_code: resp.status,
    decryption_key: null,
    identity,
    message:
      parsed.messages[0] ||
      (resp.status === 404
        ? 'Decryption key not yet released (HTTP 404). If past unlock time, Chiado Eon-16 keypers may be stalled (B1).'
        : `HTTP ${resp.status} while polling decryption key.`),
  };
}
