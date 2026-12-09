import {
  ESTIMATED_REGISTER_GAS,
  SHUTTER_NETWORKS,
  parseShutterApiError,
  sanitizeErrorText,
  type EndpointProbe,
  type PulseSnapshot,
  type ServiceStatus,
  type SignerBalanceSnapshot,
} from '@shutterpulse/shared';

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/**
 * Realistic minimum effective gas-price floor (1 Gwei) when estimating signer tx runway.
 * Prevents sub-gwei testnet baseFee (e.g., 7 wei on Chiado) from inflating estimates to trillions.
 */
export const MIN_EFFECTIVE_GAS_PRICE_WEI = 1_000_000_000n;

const PROBE_TIMEOUT_MS = 8000;
const DUMMY_IDENTITY_PREFIX = '0x' + '00'.repeat(31) + '01';
const CANONICAL_EVENT_COMPILE_BODY = JSON.stringify({
  contract: '0x3465a347342B72BCf800aBf814324ba4a803c32b',
  eventSig: 'event Transfer(address indexed from, address indexed to, uint256 amount)',
  arguments: [
    { name: 'from', op: 'eq', bytes: '0x456d9347342B72BCf800bBf117391ac2f807c6bF' },
    { name: 'amount', op: 'gte', number: '25433' },
  ],
});
const INVALID_EVENT_COMPILE_B2_BODY = JSON.stringify({
  contract: '0x0000000000000000000000000000000000000000',
  eventSig: '',
  arguments: [],
});

async function fetchWithTimeout(
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit = {},
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function rpcCall(
  fetchImpl: FetchLike,
  rpcUrl: string,
  method: string,
  params: unknown[],
): Promise<string> {
  const resp = await fetchWithTimeout(fetchImpl, rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (!resp.ok) {
    throw new Error(`RPC HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as { result?: string; error?: { message?: string } };
  if (data.error) {
    throw new Error(data.error.message || 'RPC returned error');
  }
  if (typeof data.result !== 'string') {
    throw new Error(`RPC ${method} missing hex result`);
  }
  return data.result;
}

function weiToXdai(wei: bigint): number {
  // Exact 6 decimal places without float overflow
  const scaled = (wei * 1_000_000n) / 1_000_000_000_000_000_000n;
  return Number(scaled) / 1_000_000;
}

function computeAlertLevel(balanceXdai: number): 'healthy' | 'warning' | 'critical' {
  if (balanceXdai < 0.1) return 'critical';
  if (balanceXdai < 0.5) return 'warning';
  return 'healthy';
}

export async function probeSignerBalance(
  network: 'chiado' | 'mainnet',
  fetchImpl: FetchLike = fetch,
): Promise<SignerBalanceSnapshot> {
  const cfg = SHUTTER_NETWORKS[network];
  const started = Date.now();
  const checkedAt = new Date().toISOString();

  try {
    const [balHex, gasHex, blockHex] = await Promise.all([
      rpcCall(fetchImpl, cfg.rpcUrl, 'eth_getBalance', [cfg.signerAddress, 'latest']),
      rpcCall(fetchImpl, cfg.rpcUrl, 'eth_gasPrice', []),
      rpcCall(fetchImpl, cfg.rpcUrl, 'eth_blockNumber', []),
    ]);

    const balanceWei = BigInt(balHex);
    const gasPriceWei = BigInt(gasHex);
    const effectiveGasPrice =
      gasPriceWei >= MIN_EFFECTIVE_GAS_PRICE_WEI ? gasPriceWei : MIN_EFFECTIVE_GAS_PRICE_WEI;
    const txCostWei = ESTIMATED_REGISTER_GAS * effectiveGasPrice;
    const estLeftBig = txCostWei > 0n ? balanceWei / txCostWei : 0n;
    const estimatedRegistrationsLeft =
      estLeftBig > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(estLeftBig);

    const balanceXdai = weiToXdai(balanceWei);
    const blockNumber = Number(BigInt(blockHex));

    return {
      network,
      address: cfg.signerAddress,
      balance_xdai: balanceXdai,
      estimated_registrations_left: estimatedRegistrationsLeft,
      alert_level: computeAlertLevel(balanceXdai),
      rpc_latency_ms: Math.max(1, Date.now() - started),
      block_number: blockNumber,
      checked_at: checkedAt,
    };
  } catch {
    return {
      network,
      address: cfg.signerAddress,
      balance_xdai: -1,
      estimated_registrations_left: 0,
      alert_level: 'warning',
      rpc_latency_ms: Math.max(1, Date.now() - started),
      block_number: 0,
      checked_at: checkedAt,
    };
  }
}

async function probeChiadoGetData(
  fetchImpl: FetchLike,
): Promise<{ probe: EndpointProbe; eon: number | null }> {
  const cfg = SHUTTER_NETWORKS.chiado;
  const url = `${cfg.apiBase}/time/get_data_for_encryption?address=${cfg.signerAddress}&identityPrefix=${DUMMY_IDENTITY_PREFIX}`;
  const started = Date.now();
  try {
    const resp = await fetchWithTimeout(fetchImpl, url, { method: 'GET' });
    const latencyMs = Math.max(1, Date.now() - started);
    const corsHeader = resp.headers.get('access-control-allow-origin');
    const text = await resp.text();
    let eon: number | null = null;
    let ok = false;
    let note: string | undefined;

    if (resp.ok) {
      try {
        const json = JSON.parse(text) as { message?: { eon?: number; eon_key?: string } };
        if (typeof json.message?.eon === 'number') {
          eon = json.message.eon;
          ok = Boolean(json.message.eon_key);
        }
        note = corsHeader ? `CORS: ${corsHeader}` : 'CORS header absent';
      } catch {
        note = 'Non-JSON 200 payload';
      }
    } else {
      const parsed = parseShutterApiError(text, resp.status);
      note = sanitizeErrorText(parsed.messages[0] || `HTTP ${resp.status}`) ?? `HTTP ${resp.status}`;
    }

    return {
      eon,
      probe: {
        id: 'chiado_get_data',
        label: 'Chiado Encryption Data',
        network: 'chiado',
        url,
        status_code: resp.status,
        latency_ms: latencyMs,
        ok,
        note,
      },
    };
  } catch (err) {
    return {
      eon: null,
      probe: {
        id: 'chiado_get_data',
        label: 'Chiado Encryption Data',
        network: 'chiado',
        url,
        status_code: 0,
        latency_ms: Math.max(1, Date.now() - started),
        ok: false,
        note: sanitizeErrorText(err instanceof Error ? err.message : String(err)) ?? 'Fetch error',
      },
    };
  }
}

async function probeDocsEndpoint(
  fetchImpl: FetchLike,
  id: string,
  label: string,
  url: string,
): Promise<EndpointProbe> {
  const started = Date.now();
  try {
    const resp = await fetchWithTimeout(fetchImpl, url, { method: 'GET', redirect: 'manual' });
    const latencyMs = Math.max(1, Date.now() - started);
    const ok = resp.status >= 200 && resp.status < 400;
    let note: string | undefined;
    if (id === 'chiado_docs_slash' && resp.status === 404) {
      note = 'B4: /docs/ returns 404 instead of Swagger index';
    } else if (resp.status >= 500) {
      note = `Inconclusive: upstream HTTP ${resp.status}`;
    }
    return {
      id,
      label,
      network: 'chiado',
      url,
      status_code: resp.status,
      latency_ms: latencyMs,
      ok,
      note,
    };
  } catch (err) {
    return {
      id,
      label,
      network: 'chiado',
      url,
      status_code: 0,
      latency_ms: Math.max(1, Date.now() - started),
      ok: false,
      note: `Inconclusive: ${sanitizeErrorText(err instanceof Error ? err.message : String(err)) ?? 'Fetch error'}`,
    };
  }
}

async function probeEventCompileValid(fetchImpl: FetchLike): Promise<EndpointProbe> {
  const url = `${SHUTTER_NETWORKS.chiado.apiBase}/event/compile_trigger_definition`;
  const started = Date.now();
  try {
    const resp = await fetchWithTimeout(fetchImpl, url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: CANONICAL_EVENT_COMPILE_BODY,
    });
    const latencyMs = Math.max(1, Date.now() - started);
    const text = await resp.text();
    let ok = false;
    let note: string | undefined;

    if (resp.ok) {
      try {
        const json = JSON.parse(text) as { trigger_definition?: string };
        ok = typeof json.trigger_definition === 'string' && json.trigger_definition.startsWith('0x');
        if (!ok) note = 'Missing top-level trigger_definition hex';
      } catch {
        note = 'Malformed JSON in 200 response';
      }
    } else {
      const parsed = parseShutterApiError(text, resp.status);
      note = sanitizeErrorText(parsed.messages[0] || `HTTP ${resp.status}`) ?? `HTTP ${resp.status}`;
    }

    return {
      id: 'chiado_event_compile_valid',
      label: 'Chiado Event Trigger Compile',
      network: 'chiado',
      url,
      status_code: resp.status,
      latency_ms: latencyMs,
      ok,
      note,
    };
  } catch (err) {
    return {
      id: 'chiado_event_compile_valid',
      label: 'Chiado Event Trigger Compile',
      network: 'chiado',
      url,
      status_code: 0,
      latency_ms: Math.max(1, Date.now() - started),
      ok: false,
      note: sanitizeErrorText(err instanceof Error ? err.message : String(err)) ?? 'Fetch error',
    };
  }
}

async function probeEventCompileB2Bug(
  fetchImpl: FetchLike,
): Promise<{ probe: EndpointProbe; malformedBugPresent: boolean | null }> {
  const url = `${SHUTTER_NETWORKS.chiado.apiBase}/event/compile_trigger_definition`;
  const started = Date.now();
  try {
    const resp = await fetchWithTimeout(fetchImpl, url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: INVALID_EVENT_COMPILE_B2_BODY,
    });
    const latencyMs = Math.max(1, Date.now() - started);
    const text = await resp.text();
    const parsed = parseShutterApiError(text, resp.status);
    // Tri-state: true = confirmed B2 on HTTP 400; false = verified single-JSON HTTP 400; null = inconclusive (5xx/other)
    const malformedBugPresent: boolean | null =
      resp.status === 400 ? parsed.is_malformed_multi_json : null;

    return {
      malformedBugPresent,
      probe: {
        id: 'chiado_event_compile_b2_check',
        label: 'Event Compile Error JSON Integrity (B2)',
        network: 'chiado',
        url,
        status_code: resp.status,
        latency_ms: latencyMs,
        ok: malformedBugPresent === false,
        note:
          malformedBugPresent === true
            ? `B2 active: HTTP 400 concatenated ${parsed.chunk_count} JSON payloads`
            : malformedBugPresent === false
              ? 'Valid single-JSON HTTP 400 error body'
              : resp.status >= 500
                ? `Inconclusive: upstream HTTP ${resp.status}`
                : `Inconclusive: unexpected HTTP ${resp.status}`,
      },
    };
  } catch (err) {
    return {
      malformedBugPresent: null,
      probe: {
        id: 'chiado_event_compile_b2_check',
        label: 'Event Compile Error JSON Integrity (B2)',
        network: 'chiado',
        url,
        status_code: 0,
        latency_ms: Math.max(1, Date.now() - started),
        ok: false,
        note: `Inconclusive: ${sanitizeErrorText(err instanceof Error ? err.message : String(err)) ?? 'Fetch error'}`,
      },
    };
  }
}

function derivePulseStatus(
  probes: EndpointProbe[],
  balances: PulseSnapshot['signer_balances'],
): ServiceStatus {
  const getData = probes.find((p) => p.id === 'chiado_get_data');
  const eventCompile = probes.find((p) => p.id === 'chiado_event_compile_valid');

  if (!getData || !getData.ok) {
    return 'outage';
  }
  if (
    (eventCompile && !eventCompile.ok) ||
    balances.chiado.alert_level === 'critical' ||
    balances.mainnet.alert_level === 'critical'
  ) {
    return 'degraded';
  }
  return 'operational';
}

/**
 * Execute all lightweight Chiado API + public Gnosis/Chiado RPC telemetry probes.
 * Mainnet Quota Guard: NEVER calls https://shutter-api.shutter.network!
 * CPU Guard: Pure fetch + JSON parsing (< 2 ms CPU).
 */
export async function runPulseProbes(fetchImpl: FetchLike = fetch): Promise<PulseSnapshot> {
  const [getDataRes, docsSlashProbe, docsIndexProbe, compileValidProbe, compileB2Res, chiadoBal, mainnetBal] =
    await Promise.all([
      probeChiadoGetData(fetchImpl),
      probeDocsEndpoint(
        fetchImpl,
        'chiado_docs_slash',
        'Swagger /docs/ Trailing Slash (B4)',
        `${SHUTTER_NETWORKS.chiado.docsBase}/`,
      ),
      probeDocsEndpoint(
        fetchImpl,
        'chiado_docs_index',
        'Swagger /docs/index.html',
        `${SHUTTER_NETWORKS.chiado.docsBase}/index.html`,
      ),
      probeEventCompileValid(fetchImpl),
      probeEventCompileB2Bug(fetchImpl),
      probeSignerBalance('chiado', fetchImpl),
      probeSignerBalance('mainnet', fetchImpl),
    ]);

  const probes: EndpointProbe[] = [
    getDataRes.probe,
    compileValidProbe,
    compileB2Res.probe,
    docsSlashProbe,
    docsIndexProbe,
  ];
  const signer_balances = { chiado: chiadoBal, mainnet: mainnetBal };

  // Tri-state B4: true = 404 confirmed; false = 2xx/3xx verified healthy; null = inconclusive (5xx/timeout/unexpected)
  const docsSlash404Present: boolean | null =
    docsSlashProbe.status_code === 404
      ? true
      : docsSlashProbe.status_code >= 200 && docsSlashProbe.status_code < 400
        ? false
        : null;

  return {
    timestamp: new Date().toISOString(),
    overall_status: derivePulseStatus(probes, signer_balances),
    chiado_eon: getDataRes.eon,
    probes,
    malformed_400_bug_present: compileB2Res.malformedBugPresent,
    docs_slash_404_present: docsSlash404Present,
    signer_balances,
  };
}
