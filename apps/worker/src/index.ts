import {
  sanitizeErrorText,
  type ApiError,
  type ApiSuccess,
  type CanaryFailedStage,
  type CanaryRunRecord,
  type HistoryResponseData,
  type IncidentsResponseData,
  type OverviewResponseData,
} from '@shutterpulse/shared';
import type { Env, ExecutionContext, ScheduledController } from './env.js';
import {
  KV_KEYS,
  MAX_CANARY_HISTORY,
  buildKnownBugsLedger,
  checkAndAcquireProbeCooldown,
  computeSla24h,
  computeSlaCumulative,
  deriveEffectiveStatus,
  readCanaryHistory,
  readCanaryLatest,
  readDailyRollup,
  readIncidents,
  readPulseHistory,
  readPulseLatest,
  saveCanaryRun,
  savePulseSnapshot,
} from './kv-store.js';
import { buildSlaExportDataset, serializeSlaExportCsv } from './export.js';
import { buildR2EvidenceReport } from './r2-evidence.js';
import { runEventPreflight, type EventPreflightRequestBody } from './preflight.js';
import { runPulseProbes, type FetchLike } from './probes.js';

const DEFAULT_VERSION = '1.2.0';
const DEFAULT_CANARY_REPO = 'janitestkr-collab/shutterpulse';
const BACKUP_CANARY_STALE_MS = 55 * 60 * 1000;
const VALID_FAILED_STAGES = new Set<CanaryFailedStage>([
  null,
  'get_data',
  'encrypt',
  'register_identity',
  'poll_decryption_key',
  'decrypt',
  'verify_plaintext',
]);

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const BASE_SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

const HTML_CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data:",
  "connect-src 'self' https://shutter-api.chiado.staging.shutter.network https://shutter-api.shutter.network https://rpc.chiadochain.net https://rpc.gnosischain.com",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#090B10"/><path d="M16 3.5L26 7.5V15.5C26 21.8 21.6 26.6 16 28.5C10.4 26.6 6 21.8 6 15.5V7.5L16 3.5Z" fill="#111827" stroke="#3B82F6" stroke-width="2" stroke-linejoin="round"/><circle cx="16" cy="15.5" r="5" fill="none" stroke="#60A5FA" stroke-width="1.8"/><path d="M16 10.5L19.8 14.3M21 15.5L17.2 19.3M16 20.5L12.2 16.7M11 15.5L14.8 11.7" stroke="#10B981" stroke-width="1.5" stroke-linecap="round"/><circle cx="16" cy="15.5" r="1.5" fill="#F1F5F9"/></svg>`;

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(BASE_SECURITY_HEADERS)) {
    headers.set(key, value);
  }
  const contentType = (headers.get('Content-Type') ?? '').toLowerCase();
  if (contentType.includes('text/html')) {
    headers.set('Content-Security-Policy', HTML_CONTENT_SECURITY_POLICY);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function jsonSuccess<T>(data: T, status = 200, extraHeaders: Record<string, string> = {}): Response {
  const payload: ApiSuccess<T> = {
    ok: true,
    generated_at: new Date().toISOString(),
    data,
  };
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function jsonError(
  status: number,
  code: string,
  message: string,
  details?: unknown,
  extraHeaders: Record<string, string> = {},
): Response {
  const payload: ApiError = {
    ok: false,
    generated_at: new Date().toISOString(),
    error: details !== undefined ? { code, message, details } : { code, message },
  };
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

/**
 * Constant-time UTF-8 string equality check (prevents timing leaks on Bearer secret).
 * Zero Node.js built-ins.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

function checkBearerAuth(request: Request, expectedSecret: string | undefined): {
  configured: boolean;
  valid: boolean;
} {
  if (!expectedSecret || expectedSecret.length === 0) {
    return { configured: false, valid: false };
  }
  const authHeader = request.headers.get('authorization');
  if (!authHeader) return { configured: true, valid: false };
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match?.[1]) return { configured: true, valid: false };
  return { configured: true, valid: constantTimeEqual(match[1].trim(), expectedSecret) };
}

function parseCanaryRunRecord(raw: unknown): { record: CanaryRunRecord | null; error?: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { record: null, error: 'Body must be a CanaryRunRecord JSON object' };
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.run_id !== 'string' || !o.run_id.trim()) {
    return { record: null, error: 'Missing required string field: run_id' };
  }
  if (typeof o.timestamp !== 'string' || !Number.isFinite(Date.parse(o.timestamp))) {
    return { record: null, error: 'Missing or invalid ISO8601 field: timestamp' };
  }
  if (o.network !== 'chiado') {
    return { record: null, error: 'Canary network must be "chiado"' };
  }
  if (typeof o.pass !== 'boolean') {
    return { record: null, error: 'Missing required boolean field: pass' };
  }

  const failedStage = (o.failed_stage ?? null) as CanaryFailedStage;
  if (!VALID_FAILED_STAGES.has(failedStage)) {
    return { record: null, error: `Invalid failed_stage: ${String(o.failed_stage)}` };
  }

  const numOrNull = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;
  const strOrNull = (v: unknown): string | null =>
    typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

  const record: CanaryRunRecord = {
    run_id: o.run_id.trim(),
    timestamp: o.timestamp,
    network: 'chiado',
    pass: o.pass,
    failed_stage: failedStage,
    eon: numOrNull(o.eon),
    identity: strOrNull(o.identity),
    tx_hash: strOrNull(o.tx_hash),
    lead_sec: typeof o.lead_sec === 'number' && Number.isFinite(o.lead_sec) ? o.lead_sec : 65,
    decryption_timestamp: numOrNull(o.decryption_timestamp),
    get_data_latency_ms: numOrNull(o.get_data_latency_ms),
    register_latency_ms: numOrNull(o.register_latency_ms),
    key_release_delay_ms: numOrNull(o.key_release_delay_ms),
    local_encrypt_ms: numOrNull(o.local_encrypt_ms),
    local_decrypt_ms: numOrNull(o.local_decrypt_ms),
    plaintext_match: Boolean(o.plaintext_match),
    api_decrypt_commitment_match: Boolean(o.api_decrypt_commitment_match),
    poll_attempts:
      typeof o.poll_attempts === 'number' && Number.isFinite(o.poll_attempts) ? o.poll_attempts : 0,
    http_5xx_seen:
      typeof o.http_5xx_seen === 'number' && Number.isFinite(o.http_5xx_seen) ? o.http_5xx_seen : 0,
    sanitized_error: sanitizeErrorText(typeof o.sanitized_error === 'string' ? o.sanitized_error : null),
    crypto_engine: 'pure-js-noble-bls12-381',
  };

  return { record };
}

export interface WorkerRuntimeDeps {
  fetchImpl?: FetchLike;
  nowMs?: () => number;
}

export function createWorkerHandler(deps: WorkerRuntimeDeps = {}) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const getNowMs = deps.nowMs ?? (() => Date.now());

  async function routeRequest(request: Request, env: Env): Promise<Response> {
      const url = new URL(request.url);
      const { pathname } = url;

      if (pathname === '/favicon.ico' && (request.method === 'GET' || request.method === 'HEAD')) {
        return new Response(request.method === 'HEAD' ? null : FAVICON_SVG, {
          status: 200,
          headers: {
            'Content-Type': 'image/svg+xml; charset=utf-8',
            'Cache-Control': 'public, max-age=86400',
          },
        });
      }

      if (pathname.startsWith('/api/') && request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      // 1. GET / HEAD /api/health
      if (pathname === '/api/health' && (request.method === 'GET' || request.method === 'HEAD')) {
        let kvConnected = false;
        try {
          if (env.SHUTTERPULSE_KV) {
            await env.SHUTTERPULSE_KV.get('pulse:latest', 'text');
            kvConnected = true;
          }
        } catch {
          kvConnected = false;
        }
        if (request.method === 'HEAD') {
          return new Response(null, {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              ...CORS_HEADERS,
            },
          });
        }
        return jsonSuccess({
          status: kvConnected ? 'ok' : 'degraded',
          service: 'shutterpulse',
          version: env.SHUTTERPULSE_VERSION || DEFAULT_VERSION,
          kv_connected: kvConnected,
          cpu_guard: '<2ms (zero on-worker BLS12-381)',
        });
      }

      // 2. GET /api/overview
      if (pathname === '/api/overview' && request.method === 'GET') {
        const [pulse, canary, pulseHistory, canaryHistory, incidents] = await Promise.all([
          readPulseLatest(env.SHUTTERPULSE_KV),
          readCanaryLatest(env.SHUTTERPULSE_KV),
          readPulseHistory(env.SHUTTERPULSE_KV),
          readCanaryHistory(env.SHUTTERPULSE_KV),
          readIncidents(env.SHUTTERPULSE_KV),
        ]);
        const dailyRollup = await readDailyRollup(env.SHUTTERPULSE_KV, pulseHistory, canaryHistory);

        const data: OverviewResponseData = {
          effective_status: deriveEffectiveStatus(pulse, canary),
          pulse,
          canary,
          sla_24h: computeSla24h(pulseHistory, canaryHistory, getNowMs()),
          sla_cumulative: computeSlaCumulative(dailyRollup),
          incidents: incidents.filter((i) => i.status === 'open'),
          signer_balances: pulse?.signer_balances ?? null,
          known_bugs: buildKnownBugsLedger(pulse, canary),
        };
        return jsonSuccess(data, 200, { 'Cache-Control': 'public, max-age=30' });
      }

      // 2b. GET /api/export/sla?format=json|csv
      if (pathname === '/api/export/sla' && request.method === 'GET') {
        const format = (url.searchParams.get('format') ?? 'json').trim().toLowerCase();
        if (format !== 'json' && format !== 'csv') {
          return jsonError(400, 'INVALID_FORMAT', 'Supported export formats are "json" and "csv".');
        }

        const [latestPulse, pulseHistory, canaryHistory] = await Promise.all([
          readPulseLatest(env.SHUTTERPULSE_KV),
          readPulseHistory(env.SHUTTERPULSE_KV),
          readCanaryHistory(env.SHUTTERPULSE_KV),
        ]);
        const dailyRollup = await readDailyRollup(env.SHUTTERPULSE_KV, pulseHistory, canaryHistory);
        const dataset = buildSlaExportDataset({
          dailyRollup,
          pulseHistory,
          canaryHistory,
          latestPulse,
          nowIso: new Date(getNowMs()).toISOString(),
        });

        if (format === 'csv') {
          const csv = serializeSlaExportCsv(dataset);
          return new Response(csv, {
            status: 200,
            headers: {
              'Content-Type': 'text/csv; charset=utf-8',
              'Content-Disposition': 'attachment; filename="shutterpulse-sla-export.csv"',
              'Cache-Control': 'public, max-age=60',
              ...CORS_HEADERS,
            },
          });
        }

        return new Response(JSON.stringify(dataset, null, 2), {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': 'attachment; filename="shutterpulse-sla-export.json"',
            'Cache-Control': 'public, max-age=60',
            ...CORS_HEADERS,
          },
        });
      }

      // 2c. GET /api/report/r2-evidence.json
      if (pathname === '/api/report/r2-evidence.json') {
        if (request.method !== 'GET') {
          const allowHeaders = {
            Allow: 'GET, OPTIONS',
            'Cache-Control': 'no-store',
          };
          if (request.method === 'HEAD') {
            return new Response(null, {
              status: 405,
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                ...CORS_HEADERS,
                ...allowHeaders,
              },
            });
          }
          return jsonError(
            405,
            'METHOD_NOT_ALLOWED',
            'Use GET for R2 evidence.',
            undefined,
            allowHeaders,
          );
        }

        const nowMs = getNowMs();
        if (!env.SHUTTERPULSE_KV || typeof env.SHUTTERPULSE_KV.get !== 'function') {
          return jsonError(
            503,
            'R2_SOURCE_UNAVAILABLE',
            'Canary history is temporarily unavailable.',
            undefined,
            { 'Cache-Control': 'no-store' },
          );
        }

        let rawText: string | null;
        try {
          rawText = await env.SHUTTERPULSE_KV.get(KV_KEYS.CANARY_HISTORY, 'text');
        } catch {
          return jsonError(
            503,
            'R2_SOURCE_UNAVAILABLE',
            'Canary history is temporarily unavailable.',
            undefined,
            { 'Cache-Control': 'no-store' },
          );
        }

        let parsedHistory: unknown[] | null = null;
        if (rawText !== null) {
          if (typeof rawText !== 'string') {
            return jsonError(
              503,
              'R2_SOURCE_INVALID',
              'Canary history is invalid.',
              undefined,
              { 'Cache-Control': 'no-store' },
            );
          }
          let parsed: unknown;
          try {
            parsed = JSON.parse(rawText);
          } catch {
            return jsonError(
              503,
              'R2_SOURCE_INVALID',
              'Canary history is invalid.',
              undefined,
              { 'Cache-Control': 'no-store' },
            );
          }
          if (!Array.isArray(parsed) || parsed.length > MAX_CANARY_HISTORY) {
            return jsonError(
              503,
              'R2_SOURCE_INVALID',
              'Canary history is invalid.',
              undefined,
              { 'Cache-Control': 'no-store' },
            );
          }
          parsedHistory = parsed;
        }

        const report = buildR2EvidenceReport(parsedHistory, nowMs);
        return new Response(JSON.stringify(report, null, 2), {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': 'attachment; filename="shutterpulse-r2-evidence.json"',
            'Cache-Control': 'no-store',
            ...CORS_HEADERS,
          },
        });
      }

      // 3. GET /api/history?hours=24
      if (pathname === '/api/history' && request.method === 'GET') {
        const rawHours = Number(url.searchParams.get('hours') ?? '24');
        const hours = Number.isFinite(rawHours) ? Math.min(168, Math.max(1, Math.round(rawHours))) : 24;
        const cutoffMs = getNowMs() - hours * 60 * 60 * 1000;

        const [pulseHistory, canaryHistory] = await Promise.all([
          readPulseHistory(env.SHUTTERPULSE_KV),
          readCanaryHistory(env.SHUTTERPULSE_KV),
        ]);

        const data: HistoryResponseData = {
          hours,
          pulse_history: pulseHistory.filter((p) => {
            const t = Date.parse(p.timestamp);
            return Number.isFinite(t) && t >= cutoffMs;
          }),
          canary_history: canaryHistory.filter((c) => {
            const t = Date.parse(c.timestamp);
            return Number.isFinite(t) && t >= cutoffMs;
          }),
        };
        return jsonSuccess(data, 200, { 'Cache-Control': 'public, max-age=60' });
      }

      // 4. GET /api/incidents
      if (pathname === '/api/incidents' && request.method === 'GET') {
        const [incidents, pulse, canary] = await Promise.all([
          readIncidents(env.SHUTTERPULSE_KV),
          readPulseLatest(env.SHUTTERPULSE_KV),
          readCanaryLatest(env.SHUTTERPULSE_KV),
        ]);
        const data: IncidentsResponseData = {
          incidents,
          known_bugs: buildKnownBugsLedger(pulse, canary),
        };
        return jsonSuccess(data, 200, { 'Cache-Control': 'public, max-age=30' });
      }

      // 5. POST /api/event/preflight
      if (pathname === '/api/event/preflight' && request.method === 'POST') {
        let body: EventPreflightRequestBody;
        try {
          body = (await request.json()) as EventPreflightRequestBody;
        } catch {
          return jsonError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
        }
        const result = await runEventPreflight(body, fetchImpl);
        return jsonSuccess(result);
      }

      // 6. POST /api/canary/ingest (also accepts /api/canary/report alias)
      if (
        (pathname === '/api/canary/ingest' || pathname === '/api/canary/report') &&
        request.method === 'POST'
      ) {
        const auth = checkBearerAuth(request, env.CANARY_INGEST_SECRET);
        if (!auth.configured) {
          return jsonError(503, 'INGEST_SECRET_UNCONFIGURED', 'CANARY_INGEST_SECRET is not configured.');
        }
        if (!auth.valid) {
          return jsonError(401, 'UNAUTHORIZED', 'Invalid or missing Bearer token.');
        }

        let rawBody: unknown;
        try {
          rawBody = await request.json();
        } catch {
          return jsonError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
        }

        const parsed = parseCanaryRunRecord(rawBody);
        if (!parsed.record) {
          return jsonError(400, 'INVALID_CANARY_PAYLOAD', parsed.error ?? 'Invalid CanaryRunRecord.');
        }

        const { stored, incidentChanged } = await saveCanaryRun(env.SHUTTERPULSE_KV, parsed.record);
        return jsonSuccess(
          {
            stored: true,
            run_id: stored.run_id,
            pass: stored.pass,
            sanitized_error: stored.sanitized_error,
            incident_changed: incidentChanged,
          },
          201,
        );
      }

      // 7. POST /api/probe/now
      if (pathname === '/api/probe/now' && request.method === 'POST') {
        const auth = checkBearerAuth(request, env.CANARY_INGEST_SECRET);
        if (!auth.valid) {
          const cooldown = await checkAndAcquireProbeCooldown(env.SHUTTERPULSE_KV, getNowMs());
          if (!cooldown.allowed) {
            return jsonError(
              429,
              'PROBE_COOLDOWN_ACTIVE',
              `On-demand probe is rate-limited; retry after ${cooldown.retryAfterSec}s.`,
              { retry_after_sec: cooldown.retryAfterSec },
              { 'Retry-After': String(cooldown.retryAfterSec) },
            );
          }
        }

        const snapshot = await runPulseProbes(fetchImpl);
        const { incidentChanged } = await savePulseSnapshot(env.SHUTTERPULSE_KV, snapshot);
        return jsonSuccess({ snapshot, incident_changed: incidentChanged });
      }

      if (pathname.startsWith('/api/')) {
        return jsonError(404, 'NOT_FOUND', `Unknown API route: ${request.method} ${pathname}`);
      }

      // Static SPA assets fallback
      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      return jsonError(404, 'NOT_FOUND', 'Static assets binding not mounted.');
  }

  return {
    async fetch(request: Request, env: Env, _ctx?: ExecutionContext): Promise<Response> {
      const response = await routeRequest(request, env);
      return withSecurityHeaders(response);
    },

    async scheduled(_controller: ScheduledController, env: Env, ctx?: ExecutionContext): Promise<void> {
      const work = (async () => {
        const snapshot = await runPulseProbes(fetchImpl);
        await savePulseSnapshot(env.SHUTTERPULSE_KV, snapshot);

        // Optional secret-guarded backup dispatch: ONLY fires if GH_CANARY_DISPATCH_TOKEN is configured
        // AND the latest canary is missing or >= 55 min stale (prevents duplicates when GitHub cron works).
        const dispatchToken = env.GH_CANARY_DISPATCH_TOKEN?.trim();
        if (dispatchToken) {
          try {
            const latestCanary = await readCanaryLatest(env.SHUTTERPULSE_KV);
            const lastMs = latestCanary ? Date.parse(latestCanary.timestamp) : 0;
            const ageMs = Number.isFinite(lastMs) && lastMs > 0 ? getNowMs() - lastMs : Infinity;
            if (ageMs >= BACKUP_CANARY_STALE_MS) {
              const repo = (env.GH_CANARY_REPO?.trim() || DEFAULT_CANARY_REPO).replace(/^\/+|\/+$/g, '');
              await fetchImpl(
                `https://api.github.com/repos/${repo}/actions/workflows/canary.yml/dispatches`,
                {
                  method: 'POST',
                  headers: {
                    Accept: 'application/vnd.github+json',
                    Authorization: `Bearer ${dispatchToken}`,
                    'Content-Type': 'application/json',
                    'User-Agent': 'ShutterPulse-Worker/1.1',
                  },
                  body: JSON.stringify({ ref: 'main' }),
                },
              );
            }
          } catch {
            // Non-fatal: never block the 15-min probe cron if GitHub API is transiently unreachable
          }
        }
      })();
      if (ctx?.waitUntil) {
        ctx.waitUntil(work);
      } else {
        await work;
      }
    },
  };
}

export default createWorkerHandler();
