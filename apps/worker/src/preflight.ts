import {
  SHUTTER_NETWORKS,
  parseShutterApiError,
  sanitizeErrorText,
  validateEventTrigger,
  type EventPreflightResult,
  type ParsedShutterApiError,
} from '@shutterpulse/shared';
import type { FetchLike } from './probes.js';

export interface EventPreflightRequestBody {
  contract?: unknown;
  eventSig?: unknown;
  arguments?: unknown;
  compile?: boolean;
  useAutoFixed?: boolean;
}

export interface LiveCompileResult {
  attempted: boolean;
  network: 'chiado';
  used_auto_fixed: boolean;
  ok: boolean;
  status_code: number;
  latency_ms: number;
  trigger_definition: string | null;
  parsed_error: ParsedShutterApiError | null;
}

export interface EventPreflightResponseData {
  validation: EventPreflightResult;
  compile_result: LiveCompileResult | null;
}

const COMPILE_TIMEOUT_MS = 8000;

export async function runEventPreflight(
  body: EventPreflightRequestBody,
  fetchImpl: FetchLike = fetch,
): Promise<EventPreflightResponseData> {
  const validation = validateEventTrigger(body);

  if (!body || body.compile !== true) {
    return { validation, compile_result: null };
  }

  const useAutoFixed = Boolean(body.useAutoFixed && validation.fixedPayload);
  const payloadToSend = useAutoFixed
    ? validation.fixedPayload
    : {
        contract: body.contract,
        eventSig: body.eventSig,
        arguments: body.arguments ?? [],
      };

  const url = `${SHUTTER_NETWORKS.chiado.apiBase}/event/compile_trigger_definition`;
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), COMPILE_TIMEOUT_MS);

  try {
    const resp = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadToSend),
      signal: controller.signal,
    });
    const latencyMs = Math.max(1, Date.now() - started);
    const rawText = await resp.text();

    if (resp.ok) {
      try {
        const parsed = JSON.parse(rawText) as { trigger_definition?: string };
        const td = typeof parsed.trigger_definition === 'string' ? parsed.trigger_definition : null;
        return {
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
        };
      } catch {
        return {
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
        };
      }
    }

    // Safely parse Shutter API error — including corrupted multi-JSON 400 (B2) — without ever 500-ing our API!
    const parsedError = parseShutterApiError(rawText, resp.status);
    return {
      validation,
      compile_result: {
        attempted: true,
        network: 'chiado',
        used_auto_fixed: useAutoFixed,
        ok: false,
        status_code: resp.status,
        latency_ms: latencyMs,
        trigger_definition: null,
        parsed_error: parsedError,
      },
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - started);
    const cleanErr = sanitizeErrorText(err instanceof Error ? err.message : String(err)) ?? 'Upstream fetch error';
    return {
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
          messages: [cleanErr],
          raw_excerpt: cleanErr,
        },
      },
    };
  } finally {
    clearTimeout(timer);
  }
}
