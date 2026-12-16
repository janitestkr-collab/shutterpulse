import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkerHandler, constantTimeEqual } from '../dist/index.js';
import { buildR2EvidenceReport } from '../dist/r2-evidence.js';
import { isChiadoBootnodeOutageStall } from '@shutterpulse/shared';
import { MIN_EFFECTIVE_GAS_PRICE_WEI, probeSignerBalance, runPulseProbes } from '../dist/probes.js';
import {
  KV_KEYS,
  MAX_CANARY_HISTORY,
  MAX_DAILY_ROLLUP_DAYS,
  MAX_PULSE_HISTORY,
  savePulseSnapshot,
} from '../dist/kv-store.js';

function createMemoryKV() {
  const store = new Map();
  let putCount = 0;
  return {
    store,
    get putCount() {
      return putCount;
    },
    async get(key, type = 'text') {
      const val = store.get(key);
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val) : val;
    },
    async put(key, value) {
      putCount++;
      store.set(key, String(value));
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

function createMockFetch(overrides = {}) {
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.toString();
    calls.push({ url, method: init.method ?? 'GET', body: init.body });

    if (overrides.handler) {
      const custom = await overrides.handler(url, init);
      if (custom) return custom;
    }

    if (url.includes('/api/time/get_data_for_encryption')) {
      return new Response(
        JSON.stringify({ message: { eon: 16, identity: '0xabc', eon_key: '0xdef' } }),
        { status: 200, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } },
      );
    }
    if (url.endsWith('/docs/')) {
      return new Response('404 page not found', { status: 404 });
    }
    if (url.endsWith('/docs/index.html')) {
      return new Response('<html><title>Swagger UI</title></html>', { status: 200 });
    }
    if (url.includes('/api/event/compile_trigger_definition')) {
      const parsedBody = init.body ? JSON.parse(String(init.body)) : {};
      if (!parsedBody.eventSig || parsedBody.contract === '0x0000000000000000000000000000000000000000') {
        const corrupted =
          '[{"error":"description: unable to parse event trigger definition,  metadata: Contract address empty"}]' +
          '{"description":"unable to parse event trigger definition","metadata":"Contract address empty","statusCode":400}';
        return new Response(corrupted, { status: 400, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(
        JSON.stringify({ trigger_definition: '0x02f86e943465a347342b72bcf8' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('rpc.chiadochain.net') || url.includes('rpc.gnosischain.com')) {
      const rpcReq = JSON.parse(String(init.body));
      const isChiado = url.includes('chiado');
      if (rpcReq.method === 'eth_getBalance') {
        // Chiado: 3.72 xDAI, Mainnet: 2.96 xDAI
        const weiHex = isChiado
          ? '0x' + (3_720_000_000_000_000_000n).toString(16)
          : '0x' + (2_960_000_000_000_000_000n).toString(16);
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: weiHex }), { status: 200 });
      }
      if (rpcReq.method === 'eth_gasPrice') {
        // 2 gwei
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0x77359400' }), { status: 200 });
      }
      if (rpcReq.method === 'eth_blockNumber') {
        return new Response(
          JSON.stringify({ jsonrpc: '2.0', id: 1, result: isChiado ? '0x173e8ab' : '0x2540be4' }),
          { status: 200 },
        );
      }
    }
    return new Response('unexpected url: ' + url, { status: 500 });
  };

  return { fetchImpl, calls };
}

function makeCanaryPayload(overrides = {}) {
  return {
    run_id: 'canary-2026-12-08T16:00:00Z',
    timestamp: '2026-12-08T16:00:00.000Z',
    network: 'chiado',
    pass: true,
    failed_stage: null,
    eon: 16,
    identity: '0x' + 'aa'.repeat(32),
    tx_hash: '0x' + 'bb'.repeat(32),
    lead_sec: 65,
    decryption_timestamp: 1796745665,
    get_data_latency_ms: 420,
    register_latency_ms: 810,
    key_release_delay_ms: 4200,
    local_encrypt_ms: 48.2,
    local_decrypt_ms: 33.1,
    plaintext_match: true,
    api_decrypt_commitment_match: true,
    poll_attempts: 2,
    http_5xx_seen: 0,
    sanitized_error: null,
    crypto_engine: 'pure-js-noble-bls12-381',
    ...overrides,
  };
}

test('GET /api/health and CORS OPTIONS preflight respond cleanly', async () => {
  const kv = createMemoryKV();
  const worker = createWorkerHandler();
  const env = { SHUTTERPULSE_KV: kv, SHUTTERPULSE_VERSION: '1.0.0-test' };

  const optRes = await worker.fetch(new Request('https://pulse.test/api/health', { method: 'OPTIONS' }), env);
  assert.equal(optRes.status, 204);
  assert.equal(optRes.headers.get('access-control-allow-origin'), '*');

  const res = await worker.fetch(new Request('https://pulse.test/api/health'), env);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.data.status, 'ok');
  assert.equal(body.data.kv_connected, true);
  assert.equal(body.data.version, '1.0.0-test');
});

test('constantTimeEqual handles equal, unequal, and differing lengths', () => {
  assert.equal(constantTimeEqual('secret-token-123', 'secret-token-123'), true);
  assert.equal(constantTimeEqual('secret-token-123', 'secret-token-124'), false);
  assert.equal(constantTimeEqual('short', 'much-longer-secret'), false);
});

test('POST /api/canary/ingest enforces Bearer auth, sanitizes leaked internal IPs, and flips incidents', async () => {
  const kv = createMemoryKV();
  const worker = createWorkerHandler({ nowMs: () => Date.parse('2026-12-08T17:00:00.000Z') });
  const envNoSecret = { SHUTTERPULSE_KV: kv };
  const env = { SHUTTERPULSE_KV: kv, CANARY_INGEST_SECRET: 'super-secret-canary-key' };

  // Unconfigured secret -> 503
  const res503 = await worker.fetch(
    new Request('https://pulse.test/api/canary/ingest', {
      method: 'POST',
      body: JSON.stringify(makeCanaryPayload()),
    }),
    envNoSecret,
  );
  assert.equal(res503.status, 503);

  // Wrong Bearer -> 401
  const res401 = await worker.fetch(
    new Request('https://pulse.test/api/canary/ingest', {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong-token', 'Content-Type': 'application/json' },
      body: JSON.stringify(makeCanaryPayload()),
    }),
    env,
  );
  assert.equal(res401.status, 401);

  // Failing canary with leaked internal IP -> sanitized before KV write & opens incident
  const failPayload = makeCanaryPayload({
    run_id: 'canary-fail-1',
    timestamp: '2026-12-08T16:10:00.000Z',
    pass: false,
    failed_stage: 'poll_decryption_key',
    key_release_delay_ms: null,
    plaintext_match: false,
    api_decrypt_commitment_match: false,
    poll_attempts: 24,
    http_5xx_seen: 2,
    sanitized_error: 'HTTP 500: dial tcp 10.42.9.17:3000: connect: connection refused (peer 192.168.0.5:8545)',
  });

  const resFail1 = await worker.fetch(
    new Request('https://pulse.test/api/canary/ingest', {
      method: 'POST',
      headers: { Authorization: 'Bearer super-secret-canary-key', 'Content-Type': 'application/json' },
      body: JSON.stringify(failPayload),
    }),
    env,
  );
  assert.equal(resFail1.status, 201);
  const fail1Json = await resFail1.json();
  assert.equal(fail1Json.data.incident_changed, true);
  assert.ok(!fail1Json.data.sanitized_error.includes('10.42.9.17'));
  assert.ok(!fail1Json.data.sanitized_error.includes('192.168.0.5'));

  // Verify raw KV value itself has ZERO leaked IPs!
  const storedCanaryRaw = kv.store.get(KV_KEYS.CANARY_LATEST);
  assert.ok(!storedCanaryRaw.includes('10.42.9.17'));
  assert.ok(!storedCanaryRaw.includes('192.168.0.5'));

  // Repeat failure -> does NOT open duplicate incident (saves KV write!)
  const resFail2 = await worker.fetch(
    new Request('https://pulse.test/api/canary/ingest', {
      method: 'POST',
      headers: { Authorization: 'Bearer super-secret-canary-key', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...failPayload, run_id: 'canary-fail-2', timestamp: '2026-12-08T16:40:00.000Z' }),
    }),
    env,
  );
  const fail2Json = await resFail2.json();
  assert.equal(fail2Json.data.incident_changed, false);

  // Recovery pass -> resolves open incident!
  const resPass = await worker.fetch(
    new Request('https://pulse.test/api/canary/ingest', {
      method: 'POST',
      headers: { Authorization: 'Bearer super-secret-canary-key', 'Content-Type': 'application/json' },
      body: JSON.stringify(makeCanaryPayload({ run_id: 'canary-pass-3', timestamp: '2026-12-08T16:55:00.000Z' })),
    }),
    env,
  );
  const passJson = await resPass.json();
  assert.equal(passJson.data.incident_changed, true);

  // Check /api/incidents shows 1 resolved incident
  const incRes = await worker.fetch(new Request('https://pulse.test/api/incidents'), env);
  const incBody = await incRes.json();
  assert.equal(incBody.data.incidents.length, 1);
  assert.equal(incBody.data.incidents[0].status, 'resolved');
  assert.equal(incBody.data.incidents[0].resolved_at, '2026-12-08T16:55:00.000Z');
  assert.equal(incBody.data.known_bugs.length, 5);
});

test('Ring buffers cap canary:history:48 at 48 and pulse:history:24h at 96', async () => {
  const kv = createMemoryKV();
  const worker = createWorkerHandler();
  const env = { SHUTTERPULSE_KV: kv, CANARY_INGEST_SECRET: 'tok' };

  for (let i = 0; i < 55; i++) {
    const ts = new Date(Date.parse('2026-12-08T00:00:00Z') + i * 60_000).toISOString();
    const res = await worker.fetch(
      new Request('https://pulse.test/api/canary/ingest', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify(makeCanaryPayload({ run_id: `run-${i}`, timestamp: ts })),
      }),
      env,
    );
    assert.equal(res.status, 201);
  }
  const canaryHist = await kv.get(KV_KEYS.CANARY_HISTORY, 'json');
  assert.equal(canaryHist.length, MAX_CANARY_HISTORY);
  assert.equal(canaryHist[0].run_id, 'run-7');
  assert.equal(canaryHist[canaryHist.length - 1].run_id, 'run-54');

  for (let i = 0; i < 105; i++) {
    await savePulseSnapshot(kv, {
      timestamp: new Date(Date.parse('2026-12-08T00:00:00Z') + i * 60_000).toISOString(),
      overall_status: 'operational',
      chiado_eon: 16,
      probes: [{ id: 'chiado_get_data', label: 'Chiado', network: 'chiado', url: 'u', status_code: 200, latency_ms: 100, ok: true }],
      malformed_400_bug_present: true,
      docs_slash_404_present: true,
      signer_balances: {
        chiado: { network: 'chiado', address: '0x1', balance_xdai: 3.7, estimated_registrations_left: 10000, alert_level: 'healthy', rpc_latency_ms: 50, block_number: 1, checked_at: '2026-12-08T00:00:00Z' },
        mainnet: { network: 'mainnet', address: '0x2', balance_xdai: 2.9, estimated_registrations_left: 10000, alert_level: 'healthy', rpc_latency_ms: 50, block_number: 2, checked_at: '2026-12-08T00:00:00Z' },
      },
    });
  }
  const pulseHist = await kv.get(KV_KEYS.PULSE_HISTORY, 'json');
  assert.equal(pulseHist.length, MAX_PULSE_HISTORY);
});

test('Scheduled cron & POST /api/probe/now obey Mainnet Quota Guard & 60s cooldown, and feed /api/overview + /api/history', async () => {
  const kv = createMemoryKV();
  const { fetchImpl, calls } = createMockFetch();
  let fakeNow = Date.parse('2026-12-08T16:30:00.000Z');
  const worker = createWorkerHandler({ fetchImpl, nowMs: () => fakeNow });
  const env = { SHUTTERPULSE_KV: kv, CANARY_INGEST_SECRET: 'tok' };

  // Trigger scheduled cron
  await worker.scheduled({ cron: '*/15 * * * *', scheduledTime: fakeNow, noRetry() {} }, env);

  // Assert ZERO automated Mainnet Shutter API calls!
  const mainnetShutterCalls = calls.filter((c) => c.url.includes('shutter-api.shutter.network'));
  assert.equal(mainnetShutterCalls.length, 0, 'Mainnet Shutter API MUST NEVER be called by automated probes!');
  assert.ok(calls.some((c) => c.url.includes('rpc.gnosischain.com')));
  assert.ok(calls.some((c) => c.url.includes('rpc.chiadochain.net')));

  // Public POST /api/probe/now succeeds first time, then 429 within 60s, then succeeds after 61s!
  const probe1 = await worker.fetch(new Request('https://pulse.test/api/probe/now', { method: 'POST' }), env);
  assert.equal(probe1.status, 200);
  const probe1Body = await probe1.json();
  assert.equal(probe1Body.data.snapshot.chiado_eon, 16);
  assert.equal(probe1Body.data.snapshot.malformed_400_bug_present, true);
  assert.equal(probe1Body.data.snapshot.docs_slash_404_present, true);
  assert.equal(probe1Body.data.snapshot.signer_balances.chiado.balance_xdai, 3.72);
  assert.equal(probe1Body.data.snapshot.signer_balances.mainnet.balance_xdai, 2.96);
  assert.ok(probe1Body.data.snapshot.signer_balances.mainnet.estimated_registrations_left > 10000);

  const probe2 = await worker.fetch(new Request('https://pulse.test/api/probe/now', { method: 'POST' }), env);
  assert.equal(probe2.status, 429);
  assert.ok(Number(probe2.headers.get('retry-after')) > 0);

  fakeNow += 61_000;
  const probe3 = await worker.fetch(new Request('https://pulse.test/api/probe/now', { method: 'POST' }), env);
  assert.equal(probe3.status, 200);

  // Ingest 3 canaries to verify real SLA p50/p95 & pass rate computation
  const regLatencies = [700, 900, 1400];
  const relDelays = [2500, 4000, null];
  for (let i = 0; i < 3; i++) {
    await worker.fetch(
      new Request('https://pulse.test/api/canary/ingest', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify(
          makeCanaryPayload({
            run_id: `sla-${i}`,
            timestamp: new Date(fakeNow - (3 - i) * 1800_000).toISOString(),
            pass: i < 2,
            failed_stage: i < 2 ? null : 'poll_decryption_key',
            register_latency_ms: regLatencies[i],
            key_release_delay_ms: relDelays[i],
          }),
        ),
      }),
      env,
    );
  }

  const ovRes = await worker.fetch(new Request('https://pulse.test/api/overview'), env);
  assert.equal(ovRes.status, 200);
  assert.equal(ovRes.headers.get('cache-control'), 'public, max-age=30');
  const ov = (await ovRes.json()).data;

  assert.equal(ov.effective_status, 'degraded'); // latest canary failed!
  assert.equal(ov.sla_24h.uptime_pct, 100);
  assert.equal(ov.sla_24h.p50_register_ms, 900);
  assert.equal(ov.sla_24h.p95_register_ms, 1400);
  assert.equal(ov.sla_24h.p50_key_release_ms, 2500);
  assert.equal(ov.sla_24h.canary_runs_24h, 3);
  assert.equal(ov.sla_24h.canary_pass_count_24h, 2);
  assert.equal(ov.sla_24h.canary_pass_rate_24h, 66.67);
  assert.equal(ov.incidents.length, 1); // active open chiado-key-release incident
  assert.equal(ov.known_bugs.find((b) => b.id === 'B1').live_detected, true);
  assert.equal(ov.known_bugs.find((b) => b.id === 'B2').live_detected, true);
  assert.equal(ov.known_bugs.find((b) => b.id === 'B4').live_detected, true);

  const histRes = await worker.fetch(new Request('https://pulse.test/api/history?hours=24'), env);
  assert.equal(histRes.status, 200);
  assert.equal(histRes.headers.get('cache-control'), 'public, max-age=60');
  const hist = (await histRes.json()).data;
  assert.equal(hist.hours, 24);
  assert.equal(hist.pulse_history.length, 3);
  assert.equal(hist.canary_history.length, 3);
});

test('POST /api/event/preflight validates, auto-fixes, and safely parses malformed multi-JSON 400 from Chiado', async () => {
  const kv = createMemoryKV();
  const { fetchImpl } = createMockFetch();
  const worker = createWorkerHandler({ fetchImpl });
  const env = { SHUTTERPULSE_KV: kv };

  // 1. Offline validation with B3 README errors -> autoFixed + fixedPayload valid
  const preRes1 = await worker.fetch(
    new Request('https://pulse.test/api/event/preflight', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contract: '0x3465a347342B72BCf800aBf814324ba4a803c32b',
        eventSig: 'event Transfer(indexed from address, indexed to address, uint256 amount)',
        arguments: [
          { name: 'from', op: 'eq', bytes: '0x456d9347342B72BCf800bBf117391ac2f807c6bF' },
          { name: 'amount', op: 'gte', number: 25433 },
        ],
        compile: true,
        useAutoFixed: true,
      }),
    }),
    env,
  );
  assert.equal(preRes1.status, 200);
  const d1 = (await preRes1.json()).data;
  assert.equal(d1.validation.autoFixed, true);
  assert.equal(d1.validation.fixedValid, true);
  assert.equal(d1.compile_result.ok, true);
  assert.equal(d1.compile_result.used_auto_fixed, true);
  assert.ok(d1.compile_result.trigger_definition.startsWith('0x'));

  // 2. Live proxy compile with invalid zero contract -> Shutter returns corrupted multi-JSON 400, our API returns clean 200!
  const preRes2 = await worker.fetch(
    new Request('https://pulse.test/api/event/preflight', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contract: '0x0000000000000000000000000000000000000000',
        eventSig: '',
        arguments: [],
        compile: true,
      }),
    }),
    env,
  );
  assert.equal(preRes2.status, 200);
  const d2 = (await preRes2.json()).data;
  assert.equal(d2.compile_result.ok, false);
  assert.equal(d2.compile_result.status_code, 400);
  assert.equal(d2.compile_result.parsed_error.is_malformed_multi_json, true);
  assert.equal(d2.compile_result.parsed_error.chunk_count, 2);
});

test('probeSignerBalance enforces 1 Gwei minimum gas-price floor on sub-gwei testnet RPCs (SP-P1-3)', async () => {
  assert.equal(MIN_EFFECTIVE_GAS_PRICE_WEI, 1_000_000_000n);

  const subGweiFetch = async (_input, init = {}) => {
    const rpcReq = JSON.parse(String(init.body));
    if (rpcReq.method === 'eth_getBalance') {
      // 3.7261 xDAI in wei
      return new Response(
        JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0x' + (3_726_100_000_000_000_000n).toString(16) }),
        { status: 200 },
      );
    }
    if (rpcReq.method === 'eth_gasPrice') {
      // 7 wei — real Chiado testnet sub-gwei baseFee!
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0x7' }), { status: 200 });
    }
    if (rpcReq.method === 'eth_blockNumber') {
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0x173e8ab' }), { status: 200 });
    }
    return new Response('unexpected', { status: 500 });
  };

  const snap = await probeSignerBalance('chiado', subGweiFetch);
  assert.equal(snap.balance_xdai, 3.7261);
  // 3_726_100_000_000_000_000n / (46860n * 1_000_000_000n) = 79515
  assert.equal(snap.estimated_registrations_left, 79515);
  assert.ok(snap.estimated_registrations_left < 1_000_000, 'Must never inflate to trillions');
});

test('Security headers and real SVG /favicon.ico apply across API, favicon, and ASSETS HTML (SP-P1-2)', async () => {
  const kv = createMemoryKV();
  const worker = createWorkerHandler();
  const env = {
    SHUTTERPULSE_KV: kv,
    ASSETS: {
      async fetch() {
        return new Response('<!doctype html><html><body>OK</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      },
    },
  };

  // 1. HTML / receives all security headers + Content-Security-Policy
  const htmlRes = await worker.fetch(new Request('https://pulse.test/'), env);
  assert.equal(htmlRes.status, 200);
  assert.equal(htmlRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(htmlRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(htmlRes.headers.get('x-frame-options'), 'DENY');
  assert.equal(htmlRes.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');
  const csp = htmlRes.headers.get('content-security-policy') ?? '';
  assert.ok(csp.includes("script-src 'self'"));
  assert.ok(csp.includes('https://shutter-api.chiado.staging.shutter.network'));
  assert.ok(csp.includes('https://rpc.gnosischain.com'));

  // 2. /api/health (GET + HEAD) receives security headers (without HTML CSP)
  const apiRes = await worker.fetch(new Request('https://pulse.test/api/health'), env);
  assert.equal(apiRes.status, 200);
  assert.equal(apiRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(apiRes.headers.get('x-frame-options'), 'DENY');
  assert.equal(apiRes.headers.get('content-security-policy'), null);

  const apiHead = await worker.fetch(new Request('https://pulse.test/api/health', { method: 'HEAD' }), env);
  assert.equal(apiHead.status, 200);
  assert.equal(apiHead.headers.get('x-content-type-options'), 'nosniff');

  // 3. /favicon.ico (GET + HEAD) returns 200 image/svg+xml + security headers
  const favGet = await worker.fetch(new Request('https://pulse.test/favicon.ico'), env);
  assert.equal(favGet.status, 200);
  assert.ok((favGet.headers.get('content-type') ?? '').startsWith('image/svg+xml'));
  assert.equal(favGet.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(favGet.headers.get('x-frame-options'), 'DENY');
  const favBody = await favGet.text();
  assert.ok(favBody.includes('<svg'));

  const favHead = await worker.fetch(new Request('https://pulse.test/favicon.ico', { method: 'HEAD' }), env);
  assert.equal(favHead.status, 200);
  assert.ok((favHead.headers.get('content-type') ?? '').startsWith('image/svg+xml'));
  assert.equal(await favHead.text(), '');
});

test('Tri-state B2/B4 logic returns null (inconclusive) on HTTP 502/503/network errors and never false-green', async () => {
  // 1. HTTP 502 outage across Chiado endpoints -> B2 & B4 MUST be null (never false!)
  const { fetchImpl: fetch502 } = createMockFetch({
    handler: async (url) => {
      if (url.includes('shutter-api.chiado.staging.shutter.network')) {
        return new Response('<html><title>502 Bad Gateway</title></html>', { status: 502 });
      }
      return null;
    },
  });
  const snap502 = await runPulseProbes(fetch502);
  assert.equal(snap502.malformed_400_bug_present, null, 'B2 must be null on HTTP 502');
  assert.equal(snap502.docs_slash_404_present, null, 'B4 must be null on HTTP 502');
  assert.equal(snap502.overall_status, 'outage');

  // Verify /api/overview reflects live_detected: null (never false-green)
  const kv = createMemoryKV();
  const worker = createWorkerHandler({ fetchImpl: fetch502 });
  const env = { SHUTTERPULSE_KV: kv };
  await worker.scheduled({ cron: '*/15 * * * *', scheduledTime: Date.now(), noRetry() {} }, env);
  const ov502 = (await (await worker.fetch(new Request('https://pulse.test/api/overview'), env)).json()).data;
  assert.equal(ov502.pulse.malformed_400_bug_present, null);
  assert.equal(ov502.pulse.docs_slash_404_present, null);
  assert.equal(ov502.known_bugs.find((b) => b.id === 'B2').live_detected, null);
  assert.equal(ov502.known_bugs.find((b) => b.id === 'B4').live_detected, null);

  // 2. HTTP 503 Service Unavailable -> B2 & B4 MUST be null
  const { fetchImpl: fetch503 } = createMockFetch({
    handler: async (url) => {
      if (url.includes('shutter-api.chiado.staging.shutter.network')) {
        return new Response('Service Unavailable', { status: 503 });
      }
      return null;
    },
  });
  const snap503 = await runPulseProbes(fetch503);
  assert.equal(snap503.malformed_400_bug_present, null, 'B2 must be null on HTTP 503');
  assert.equal(snap503.docs_slash_404_present, null, 'B4 must be null on HTTP 503');

  // 3. Network timeout / fetch error (status_code 0) -> B2 & B4 MUST be null
  const { fetchImpl: fetchErr } = createMockFetch({
    handler: async (url) => {
      if (url.includes('shutter-api.chiado.staging.shutter.network')) {
        throw new Error('connect ETIMEDOUT 10.0.0.5:443');
      }
      return null;
    },
  });
  const snapErr = await runPulseProbes(fetchErr);
  assert.equal(snapErr.malformed_400_bug_present, null, 'B2 must be null on network error');
  assert.equal(snapErr.docs_slash_404_present, null, 'B4 must be null on network error');
  const b2ProbeErr = snapErr.probes.find((p) => p.id === 'chiado_event_compile_b2_check');
  assert.ok(!b2ProbeErr.note.includes('10.0.0.5'), 'Probe note must redact private IP');

  // 4. Verified fixed on reachable healthy server (clean single-JSON 400 & 200 /docs/) -> false
  const { fetchImpl: fetchFixed } = createMockFetch({
    handler: async (url, init) => {
      if (url.endsWith('/docs/')) {
        return new Response('<html>Swagger</html>', { status: 200 });
      }
      if (url.includes('/api/event/compile_trigger_definition')) {
        const parsedBody = init.body ? JSON.parse(String(init.body)) : {};
        if (!parsedBody.eventSig || parsedBody.contract === '0x0000000000000000000000000000000000000000') {
          return new Response(
            JSON.stringify({ description: 'invalid trigger', statusCode: 400 }),
            { status: 400, headers: { 'Content-Type': 'application/json' } },
          );
        }
      }
      return null;
    },
  });
  const snapFixed = await runPulseProbes(fetchFixed);
  assert.equal(snapFixed.malformed_400_bug_present, false, 'Clean single-JSON 400 must be false');
  assert.equal(snapFixed.docs_slash_404_present, false, 'HTTP 200 on /docs/ must be false');

  // 5. Legacy KV 502 record with old boolean false is automatically normalized to null on read
  const legacyKv = createMemoryKV();
  await legacyKv.put(
    KV_KEYS.PULSE_LATEST,
    JSON.stringify({
      ...snap502,
      malformed_400_bug_present: false,
      docs_slash_404_present: false,
    }),
  );
  const legacyWorker = createWorkerHandler();
  const legacyOv = (
    await (await legacyWorker.fetch(new Request('https://pulse.test/api/overview'), { SHUTTERPULSE_KV: legacyKv })).json()
  ).data;
  assert.equal(legacyOv.pulse.malformed_400_bug_present, null);
  assert.equal(legacyOv.pulse.docs_slash_404_present, null);
  assert.equal(legacyOv.known_bugs.find((b) => b.id === 'B2').live_detected, null);
  assert.equal(legacyOv.known_bugs.find((b) => b.id === 'B4').live_detected, null);
});

test('14-day cumulative daily rollup (sla:daily:14d) tracks rolling 14 UTC days, backfills empty KV, and survives ring buffer truncation', async () => {
  const kv = createMemoryKV();
  const worker = createWorkerHandler({ nowMs: () => Date.parse('2026-12-20T12:00:00.000Z') });
  const env = { SHUTTERPULSE_KV: kv, CANARY_INGEST_SECRET: 'tok' };

  // Write pulses across 16 consecutive UTC days (2026-12-05 .. 2026-12-20)
  for (let d = 0; d < 16; d++) {
    const dayStr = String(5 + d).padStart(2, '0');
    const isOutageDay = d === 15; // Dec 20 has 502 inconclusive
    await savePulseSnapshot(kv, {
      timestamp: `2026-12-${dayStr}T10:00:00.000Z`,
      overall_status: isOutageDay ? 'outage' : 'operational',
      chiado_eon: isOutageDay ? null : 16,
      probes: [
        {
          id: 'chiado_get_data',
          label: 'Chiado Encryption Data',
          network: 'chiado',
          url: 'https://shutter-api.chiado.staging.shutter.network/api/time/get_data_for_encryption',
          status_code: isOutageDay ? 502 : 200,
          latency_ms: 200 + d * 10,
          ok: !isOutageDay,
        },
        {
          id: 'chiado_event_compile_b2_check',
          label: 'B2',
          network: 'chiado',
          url: 'https://shutter-api.chiado.staging.shutter.network/api/event/compile_trigger_definition',
          status_code: isOutageDay ? 502 : 400,
          latency_ms: 150,
          ok: false,
        },
      ],
      malformed_400_bug_present: isOutageDay ? null : true,
      docs_slash_404_present: isOutageDay ? null : true,
      signer_balances: {
        chiado: {
          network: 'chiado',
          address: '0xd150bbf86C686de1a25820A94c2C2397e0bC54ab',
          balance_xdai: Number((3.75 - d * 0.01).toFixed(4)),
          estimated_registrations_left: 79000,
          alert_level: 'healthy',
          rpc_latency_ms: 80,
          block_number: 24380000 + d,
          checked_at: `2026-12-${dayStr}T10:00:00.000Z`,
        },
        mainnet: {
          network: 'mainnet',
          address: '0x228DefCF37Da29475F0EE2B9E4dfAeDc3b0746bc',
          balance_xdai: Number((2.97 - d * 0.005).toFixed(4)),
          estimated_registrations_left: 63000,
          alert_level: 'healthy',
          rpc_latency_ms: 95,
          block_number: 49690000 + d,
          checked_at: `2026-12-${dayStr}T10:00:00.000Z`,
        },
      },
    });
  }

  // Post 1 passing canary and 1 stalled canary via /api/canary/report alias on Dec 20
  const rep1 = await worker.fetch(
    new Request('https://pulse.test/api/canary/report', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
      body: JSON.stringify(
        makeCanaryPayload({ run_id: 'rep-pass-1', timestamp: '2026-12-20T08:00:00.000Z', pass: true }),
      ),
    }),
    env,
  );
  assert.equal(rep1.status, 201);

  const rep2 = await worker.fetch(
    new Request('https://pulse.test/api/canary/report', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
      body: JSON.stringify(
        makeCanaryPayload({
          run_id: 'rep-stall-2',
          timestamp: '2026-12-20T09:00:00.000Z',
          pass: false,
          failed_stage: 'poll_decryption_key',
          key_release_delay_ms: null,
          plaintext_match: false,
        }),
      ),
    }),
    env,
  );
  assert.equal(rep2.status, 201);

  const exportRes = await worker.fetch(new Request('https://pulse.test/api/export/sla?format=json'), env);
  assert.equal(exportRes.status, 200);
  const exported = await exportRes.json();
  assert.equal(exported.schemaVersion, 'shutterpulse-sla-v1');
  assert.equal(exported.dailyRollup.length, MAX_DAILY_ROLLUP_DAYS);
  assert.equal(exported.dailyRollup[0].date, '2026-12-07');
  assert.equal(exported.dailyRollup[13].date, '2026-12-20');

  const dec20 = exported.dailyRollup[13];
  assert.equal(dec20.pulseSamples, 1);
  assert.equal(dec20.chiadoHealthySamples, 0);
  assert.equal(dec20.chiado5xxSamples, 1);
  assert.equal(dec20.mainnetHealthySamples, 1);
  assert.equal(dec20.canaryRuns, 2);
  assert.equal(dec20.canaryDecryptedRuns, 1);
  assert.equal(dec20.canaryStalledRuns, 1);
  assert.equal(dec20.avgChiadoLatencyMs, 350);
  assert.equal(dec20.chiadoSignerMinXdai, 3.6);
  assert.equal(dec20.mainnetSignerMinXdai, 2.895);
  assert.equal(dec20.b2ConfirmedCount, 0);
  assert.equal(dec20.b2InconclusiveCount, 1);

  const dec19 = exported.dailyRollup[12];
  assert.equal(dec19.b2ConfirmedCount, 1);
  assert.equal(dec19.b2InconclusiveCount, 0);

  // Backfill test: delete sla:daily:14d key and confirm export seamlessly backfills from history
  await kv.delete(KV_KEYS.SLA_DAILY_14D);
  const backfilled = await (
    await worker.fetch(new Request('https://pulse.test/api/export/sla?format=json'), env)
  ).json();
  assert.equal(backfilled.dailyRollup.length, MAX_DAILY_ROLLUP_DAYS);
  assert.equal(backfilled.dailyRollup[13].canaryRuns, 2);
  assert.equal(backfilled.dailyRollup[13].b2InconclusiveCount, 1);
});

test('GET /api/export/sla supports JSON & RFC 4180 CSV with strict private-IP redaction and CSV formula-injection neutralization', async () => {
  const kv = createMemoryKV();
  const worker = createWorkerHandler({ nowMs: () => Date.parse('2026-12-09T12:00:00.000Z') });
  const env = { SHUTTERPULSE_KV: kv, CANARY_INGEST_SECRET: 'tok' };

  await savePulseSnapshot(kv, {
    timestamp: '2026-12-09T06:00:00.000Z',
    overall_status: 'operational',
    chiado_eon: 16,
    probes: [
      {
        id: 'chiado_get_data',
        label: 'Chiado Encryption Data',
        network: 'chiado',
        url: 'https://shutter-api.chiado.staging.shutter.network/api/time/get_data_for_encryption',
        status_code: 200,
        latency_ms: 210,
        ok: true,
      },
      {
        id: 'chiado_event_compile_b2_check',
        label: 'B2',
        network: 'chiado',
        url: 'https://shutter-api.chiado.staging.shutter.network/api/event/compile_trigger_definition',
        status_code: 400,
        latency_ms: 140,
        ok: false,
      },
    ],
    malformed_400_bug_present: true,
    docs_slash_404_present: true,
    signer_balances: {
      chiado: {
        network: 'chiado',
        address: '0xd150bbf86C686de1a25820A94c2C2397e0bC54ab',
        balance_xdai: 3.726082,
        estimated_registrations_left: 79515,
        alert_level: 'healthy',
        rpc_latency_ms: 102,
        block_number: 24382455,
        checked_at: '2026-12-09T06:00:00.000Z',
      },
      mainnet: {
        network: 'mainnet',
        address: '0x228DefCF37Da29475F0EE2B9E4dfAeDc3b0746bc',
        balance_xdai: 2.966885,
        estimated_registrations_left: 63313,
        alert_level: 'healthy',
        rpc_latency_ms: 273,
        block_number: 49695109,
        checked_at: '2026-12-09T06:00:00.000Z',
      },
    },
  });

  // Ingest canary with CSV formula injection & private IP leak attempts
  await worker.fetch(
    new Request('https://pulse.test/api/canary/ingest', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
      body: JSON.stringify(
        makeCanaryPayload({
          run_id: '=CMD|"/C calc"!A0',
          timestamp: '2026-12-09T06:15:00.000Z',
          pass: false,
          failed_stage: 'poll_decryption_key',
          key_release_delay_ms: null,
          plaintext_match: false,
          sanitized_error:
            '+HYPERLINK("http://evil.test","click") dial tcp 10.42.9.17:3000 peer 192.168.1.50:8545',
        }),
      ),
    }),
    env,
  );

  // 1. Default JSON export
  const jsonRes = await worker.fetch(new Request('https://pulse.test/api/export/sla'), env);
  assert.equal(jsonRes.status, 200);
  assert.ok((jsonRes.headers.get('content-type') ?? '').includes('application/json'));
  assert.ok((jsonRes.headers.get('content-disposition') ?? '').includes('shutterpulse-sla-export.json'));
  const jsonText = await jsonRes.text();
  assert.ok(!jsonText.includes('10.42.9.17'), 'JSON export must not leak RFC1918 10.x IP');
  assert.ok(!jsonText.includes('192.168.1.50'), 'JSON export must not leak RFC1918 192.168.x IP');
  const jsonBody = JSON.parse(jsonText);
  assert.equal(jsonBody.schemaVersion, 'shutterpulse-sla-v1');
  assert.equal(jsonBody.dailyRollup.length, 1);
  assert.equal(jsonBody.recentPulses.length, 1);
  assert.equal(jsonBody.recentCanaries.length, 1);
  assert.equal(jsonBody.currentRunway.mainnet.balance_xdai, 2.966885);

  // 2. RFC 4180 CSV export
  const csvRes = await worker.fetch(new Request('https://pulse.test/api/export/sla?format=csv'), env);
  assert.equal(csvRes.status, 200);
  assert.equal(csvRes.headers.get('content-type'), 'text/csv; charset=utf-8');
  assert.equal(
    csvRes.headers.get('content-disposition'),
    'attachment; filename="shutterpulse-sla-export.csv"',
  );
  const csvText = await csvRes.text();
  assert.ok(csvText.includes('\r\n'), 'RFC 4180 CSV must use CRLF line endings');
  assert.ok(!csvText.includes('10.42.9.17'), 'CSV export must not leak private IP');
  assert.ok(!csvText.includes('192.168.1.50'), 'CSV export must not leak private IP');
  // Verify formula neutralization on both run_id (=CMD...) and diagnostic_note (+HYPERLINK...)
  assert.ok(csvText.includes(`"'=CMD|""/C calc""!A0"`), 'CSV must neutralize leading = formula');
  assert.ok(csvText.includes(`"'+HYPERLINK(""http://evil.test"",""click"")`), 'CSV must neutralize leading + formula');

  const lines = csvText.trim().split('\r\n');
  assert.equal(lines.length, 4); // header + daily_rollup + canary_run + current_runway
  assert.ok(lines[0].startsWith('schema_version,record_type,date_or_timestamp,'));

  // 3. Invalid format returns 400
  const badRes = await worker.fetch(new Request('https://pulse.test/api/export/sla?format=xml'), env);
  assert.equal(badRes.status, 400);
});

// --- R2 Evidence Export Regression Suite (14 tests per w4-shutter-design-spec.md Section 7) ---

const R2_URL = 'https://pulse.test/api/report/r2-evidence.json';
const R2_FIXED_NOW_ISO = '2026-12-16T18:00:00.000Z';
const R2_FIXED_NOW_MS = Date.parse(R2_FIXED_NOW_ISO);
const R2_BASE_POST_MS = Date.parse('2026-12-12T00:00:00.000Z');

function createTrackedKV(initialEntries = {}) {
  const base = createMemoryKV();
  for (const [k, v] of Object.entries(initialEntries)) {
    base.store.set(k, v);
  }
  const getCalls = [];
  let deleteCount = 0;
  return {
    store: base.store,
    getCalls,
    get putCount() {
      return base.putCount;
    },
    get deleteCount() {
      return deleteCount;
    },
    snapshot() {
      return Array.from(base.store.entries());
    },
    async get(key, ...rest) {
      getCalls.push({ key, argCount: arguments.length, type: rest[0] });
      return base.get(key, ...rest);
    },
    async put(key, value) {
      return base.put(key, value);
    },
    async delete(key) {
      deleteCount++;
      return base.delete(key);
    },
  };
}

function createR2Worker(nowMs = R2_FIXED_NOW_MS) {
  let fetchCalled = 0;
  const fetchImpl = async (input) => {
    fetchCalled++;
    throw new Error(`Unexpected external fetch during R2 evidence export: ${String(input)}`);
  };
  const worker = createWorkerHandler({
    nowMs: () => nowMs,
    fetchImpl,
  });
  return {
    worker,
    fetchImpl,
    get fetchCalled() {
      return fetchCalled;
    },
  };
}

function r2Ts(minuteOffset, baseMs = R2_BASE_POST_MS) {
  return new Date(baseMs + minuteOffset * 60_000).toISOString();
}

function makeR2Pass(id, timestamp, releaseMs = 6287, overrides = {}) {
  return makeCanaryPayload({
    run_id: id,
    timestamp,
    pass: true,
    failed_stage: null,
    plaintext_match: true,
    api_decrypt_commitment_match: true,
    key_release_delay_ms: releaseMs,
    ...overrides,
  });
}

function makeR2Fail(id, timestamp, stage, releaseMs = null, overrides = {}) {
  return makeCanaryPayload({
    run_id: id,
    timestamp,
    pass: false,
    failed_stage: stage,
    plaintext_match: false,
    api_decrypt_commitment_match: false,
    key_release_delay_ms: releaseMs,
    ...overrides,
  });
}

function assertR2Invariants(report) {
  assert.equal(report.schemaVersion, 'shutterpulse-r2-evidence-v1');
  assert.equal(report.service, 'shutterpulse');
  assert.equal(report.network, 'chiado');
  assert.equal(report.noticeAtMs, 30_000);
  assert.equal(report.percentileMethod, 'nearest-rank');
  assert.equal(
    report.history.rowsRead,
    report.runs.length + report.history.duplicateRows + report.history.excludedRows,
  );
  assert.equal(
    report.all.total,
    report.preOutage.total + report.outage.total + report.postRecovery.total,
  );
  for (const cohort of [report.all, report.preOutage, report.outage, report.postRecovery]) {
    assert.equal(
      cohort.total,
      cohort.decrypted +
        cohort.preKeyFailures +
        cohort.pollStalls +
        cohort.postKeyFailures +
        cohort.unknown,
    );
    assert.ok(cohort.apiMatched <= cohort.decrypted);
    assert.equal(cohort.release.untimed, cohort.decrypted + cohort.postKeyFailures - cohort.release.n);
  }
}

test('01 · attachment reads one history key', async () => {
  // Guard self-check: a swallowed mock fetch increments harness.fetchCalled and triggers failure.
  const probeHarness = createR2Worker();
  try {
    await probeHarness.fetchImpl('https://blocked.example/probe');
  } catch {
    // intentionally swallowed
  }
  assert.equal(probeHarness.fetchCalled, 1);

  const kv = createTrackedKV({
    [KV_KEYS.CANARY_HISTORY]: JSON.stringify([makeR2Pass('p-1', r2Ts(0), 6287)]),
    [KV_KEYS.CANARY_LATEST]: JSON.stringify(makeR2Pass('latest-unused', r2Ts(1), 1111)),
  });
  const before = kv.snapshot();
  const harness = createR2Worker();
  const env = { SHUTTERPULSE_KV: kv };

  const res1 = await harness.worker.fetch(new Request(R2_URL), env);
  assert.equal(res1.status, 200);
  assert.equal(res1.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(
    res1.headers.get('content-disposition'),
    'attachment; filename="shutterpulse-r2-evidence.json"',
  );
  assert.equal(res1.headers.get('cache-control'), 'no-store');
  assert.equal(res1.headers.get('access-control-allow-origin'), '*');
  assert.equal(res1.headers.get('x-content-type-options'), 'nosniff');

  const text1 = await res1.text();
  const body1 = JSON.parse(text1);
  assert.equal('ok' in body1, false);
  assert.equal('data' in body1, false);
  assert.equal(body1.generatedAt, R2_FIXED_NOW_ISO);
  assertR2Invariants(body1);

  assert.equal(kv.getCalls.length, 1);
  assert.deepEqual(kv.getCalls[0], { key: KV_KEYS.CANARY_HISTORY, argCount: 2, type: 'text' });

  const res2 = await harness.worker.fetch(new Request(`${R2_URL}?format=csv&ignored=1`), env);
  assert.equal(res2.status, 200);
  assert.equal(res2.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(
    res2.headers.get('content-disposition'),
    'attachment; filename="shutterpulse-r2-evidence.json"',
  );
  assert.equal(res2.headers.get('cache-control'), 'no-store');
  const text2 = await res2.text();
  assert.equal(text2, text1);

  assert.equal(kv.getCalls.length, 2);
  assert.deepEqual(kv.getCalls[1], { key: KV_KEYS.CANARY_HISTORY, argCount: 2, type: 'text' });
  assert.equal(kv.putCount, 0);
  assert.equal(kv.deleteCount, 0);
  assert.equal(harness.fetchCalled, 0);
  assert.deepEqual(kv.snapshot(), before);
});

test('02 · missing empty and bad storage differ', async () => {
  const harness = createR2Worker();

  // Missing key vs stored empty array
  for (const [label, seed] of [
    ['missing', undefined],
    ['empty', '[]'],
  ]) {
    const kv = createTrackedKV(seed === undefined ? {} : { [KV_KEYS.CANARY_HISTORY]: seed });
    const res = await harness.worker.fetch(new Request(R2_URL), { SHUTTERPULSE_KV: kv });
    assert.equal(res.status, 200);
    const body = await res.json();
    assertR2Invariants(body);
    assert.equal(body.history.state, label);
    assert.equal(body.history.rowsRead, 0);
    assert.equal(body.history.atCapacity, false);
    for (const c of [body.all, body.preOutage, body.outage, body.postRecovery]) {
      assert.equal(c.total, 0);
      assert.equal(c.passRatePct, null);
      assert.equal(c.release.n, 0);
      assert.equal(c.release.p50Ms, null);
      assert.equal(c.release.p90Ms, null);
      assert.equal(c.release.p99Ms, null);
      assert.equal(c.release.medianMs, null);
      assert.equal(c.release.maxMs, null);
      assert.equal(c.release.atOrAbove30s, 0);
    }
    assert.equal(body.continuity.firstAt, null);
    assert.equal(body.continuity.lastAt, null);
    assert.equal(body.continuity.trailingPasses, 0);
    assert.equal(body.continuity.allObservedDecrypted, null);
    assert.equal(body.comparison.state, 'no_post_runs');
    assert.equal(body.comparison.n, 0);
    assert.equal(body.comparison.medianDeltaMs, null);
    assert.equal(body.comparison.maxDeltaMs, null);
    assert.equal(body.benchmark.medianMs, 6400);
    assert.equal(body.benchmark.maxMs, 14800);
    assert.equal(body.benchmark.issueP50Ms, 6370);
    assert.equal(body.benchmark.rounds, 1437);
    assert.equal(body.benchmark.pollIntervalMs, 2000);
    assert.equal(body.benchmark.forumReplyUrl, 'https://shutternetwork.discourse.group/t/1093/2');
  }

  // Invalid stored values -> 503 R2_SOURCE_INVALID
  const fortyNineRows = Array.from({ length: 49 }, (_, i) => makeR2Pass(`r-${i}`, r2Ts(i), 5000));
  const invalidPayloads = ['null', '{}', '{broken json', JSON.stringify(fortyNineRows)];
  for (const bad of invalidPayloads) {
    const kv = createTrackedKV({ [KV_KEYS.CANARY_HISTORY]: bad });
    const res = await harness.worker.fetch(new Request(R2_URL), { SHUTTERPULSE_KV: kv });
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('content-disposition'), null);
    const errBody = await res.json();
    assert.equal(errBody.ok, false);
    assert.equal(errBody.error.code, 'R2_SOURCE_INVALID');
    assert.equal(errBody.error.message, 'Canary history is invalid.');
    assert.equal('details' in errBody.error, false);
  }
  assert.equal(harness.fetchCalled, 0);
});

test('03 · read failure never becomes empty', async () => {
  const harness = createR2Worker();

  // Missing KV binding
  const resNoKv = await harness.worker.fetch(new Request(R2_URL), {});
  assert.equal(resNoKv.status, 503);
  assert.equal(resNoKv.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(resNoKv.headers.get('cache-control'), 'no-store');
  assert.equal(resNoKv.headers.get('content-disposition'), null);
  const bodyNoKv = await resNoKv.json();
  assert.equal(bodyNoKv.ok, false);
  assert.equal(bodyNoKv.error.code, 'R2_SOURCE_UNAVAILABLE');
  assert.equal(bodyNoKv.error.message, 'Canary history is temporarily unavailable.');
  assert.equal('details' in bodyNoKv.error, false);

  // KV get throws with sensitive secret marker
  const secretMarker = 'PRIVATE_KV_INTERNAL_ERR_88421';
  const throwingKv = {
    async get() {
      throw new Error(secretMarker);
    },
    async put() {},
    async delete() {},
  };
  const resThrow = await harness.worker.fetch(new Request(R2_URL), { SHUTTERPULSE_KV: throwingKv });
  assert.equal(resThrow.status, 503);
  assert.equal(resThrow.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(resThrow.headers.get('cache-control'), 'no-store');
  assert.equal(resThrow.headers.get('content-disposition'), null);
  const rawThrowText = await resThrow.text();
  assert.equal(rawThrowText.includes(secretMarker), false);
  const bodyThrow = JSON.parse(rawThrowText);
  assert.equal(bodyThrow.ok, false);
  assert.equal(bodyThrow.error.code, 'R2_SOURCE_UNAVAILABLE');
  assert.equal(bodyThrow.error.message, 'Canary history is temporarily unavailable.');
  assert.equal('details' in bodyThrow.error, false);
  assert.equal(harness.fetchCalled, 0);
});

test('04 · UTC boundaries are inclusive', async () => {
  const rows = [
    makeR2Fail('b-post', '2026-12-11T23:00:00.001Z', 'poll_decryption_key'),
    makeR2Fail('b-end-kst', '2026-12-12T08:00:00+09:00', 'poll_decryption_key'),
    makeR2Fail('b-start', '2026-12-07T00:00:00Z', 'poll_decryption_key'),
    makeR2Fail('b-pre', '2026-12-06T23:59:59.999Z', 'poll_decryption_key'),
  ];
  const kv = createTrackedKV({ [KV_KEYS.CANARY_HISTORY]: JSON.stringify(rows) });
  const harness = createR2Worker();

  const res = await harness.worker.fetch(new Request(R2_URL), { SHUTTERPULSE_KV: kv });
  assert.equal(res.status, 200);
  const body = await res.json();
  assertR2Invariants(body);

  assert.equal(body.preOutage.total, 1);
  assert.equal(body.preOutage.pollStalls, 1);
  assert.equal(body.outage.total, 2);
  assert.equal(body.outage.pollStalls, 2);
  assert.equal(body.postRecovery.total, 1);
  assert.equal(body.postRecovery.pollStalls, 1);

  const sharedStallCount = body.runs.filter((r) =>
    isChiadoBootnodeOutageStall({
      network: 'chiado',
      pass: false,
      failed_stage: r.outcome === 'poll_decryption_key' ? 'poll_decryption_key' : null,
      timestamp: r.startedAt,
    }),
  ).length;
  assert.equal(sharedStallCount, body.outage.pollStalls);

  assert.equal(body.continuity.firstAt, '2026-12-11T23:00:00.001Z');
  assert.equal(body.continuity.lastAt, '2026-12-11T23:00:00.001Z');
  assert.equal(body.postRecovery.passRatePct, 0);
  assert.equal(body.continuity.trailingPasses, 0);
  assert.equal(body.continuity.allObservedDecrypted, false);
  assert.equal(body.comparison.state, 'no_timed_releases');
  assert.equal(body.comparison.medianDeltaMs, null);
  assert.equal(body.comparison.maxDeltaMs, null);
  assert.equal(harness.fetchCalled, 0);
});

test('05 · stage separation preserves received keys', async () => {
  const dec9 = Date.parse('2026-12-09T00:00:00.000Z');
  const rows = [
    makeR2Fail('s-reg', r2Ts(0, dec9), 'register_identity', null),
    makeR2Fail('s-get', r2Ts(1, dec9), 'get_data', null),
    makeR2Fail('s-enc', r2Ts(2, dec9), 'encrypt', null),
    makeR2Fail('s-poll', r2Ts(3, dec9), 'poll_decryption_key', 120_000),
    makeR2Fail('s-dec', r2Ts(4, dec9), 'decrypt', 5000),
    makeR2Fail('s-ver', r2Ts(5, dec9), 'verify_plaintext', 7000),
    makeR2Pass('s-ok', r2Ts(6, dec9), 9000),
  ];
  const kv = createTrackedKV({ [KV_KEYS.CANARY_HISTORY]: JSON.stringify(rows) });
  const harness = createR2Worker();

  const res = await harness.worker.fetch(new Request(R2_URL), { SHUTTERPULSE_KV: kv });
  assert.equal(res.status, 200);
  const body = await res.json();
  assertR2Invariants(body);

  assert.equal(body.outage.total, 7);
  assert.equal(body.outage.preKeyFailures, 3);
  assert.equal(body.outage.pollStalls, 1);
  assert.equal(body.outage.postKeyFailures, 2);
  assert.equal(body.outage.decrypted, 1);
  assert.equal(body.outage.passRatePct, 14.29);
  assert.equal(body.outage.release.n, 3);
  assert.equal(body.outage.release.p50Ms, 7000);
  assert.equal(body.outage.release.maxMs, 9000);
  assert.equal(body.outage.release.atOrAbove30s, 0);
  assert.equal(body.runs.find((r) => r.outcome === 'poll_decryption_key').releaseMs, null);

  assert.equal(body.postRecovery.total, 0);
  assert.equal(body.comparison.state, 'no_post_runs');
  assert.equal(body.comparison.n, 0);
  assert.equal(body.comparison.medianDeltaMs, null);
  assert.equal(body.comparison.maxDeltaMs, null);
  assert.equal(harness.fetchCalled, 0);
});

test('06 · dated seven-run reference', async () => {
  const dec8 = Date.parse('2026-12-08T00:00:00.000Z');
  const postDelays = [5712, 5866, 6008, 6287, 7273, 11876, 13328];
  const rows = [
    makeR2Pass('post-6', r2Ts(6), postDelays[6]),
    makeR2Fail('out-2', r2Ts(2, dec8), 'poll_decryption_key'),
    makeR2Pass('post-0', r2Ts(0), postDelays[0]),
    makeR2Fail('out-0', r2Ts(0, dec8), 'poll_decryption_key'),
    makeR2Pass('post-4', r2Ts(4), postDelays[4]),
    makeR2Fail('out-5', r2Ts(5, dec8), 'poll_decryption_key'),
    makeR2Pass('post-2', r2Ts(2), postDelays[2]),
    makeR2Fail('out-1', r2Ts(1, dec8), 'poll_decryption_key'),
    makeR2Pass('post-5', r2Ts(5), postDelays[5]),
    makeR2Fail('out-4', r2Ts(4, dec8), 'poll_decryption_key'),
    makeR2Pass('post-1', r2Ts(1), postDelays[1]),
    makeR2Fail('out-3', r2Ts(3, dec8), 'poll_decryption_key'),
    makeR2Pass('post-3', r2Ts(3), postDelays[3]),
  ];
  const kv = createTrackedKV({ [KV_KEYS.CANARY_HISTORY]: JSON.stringify(rows) });
  const harness = createR2Worker();

  const res = await harness.worker.fetch(new Request(R2_URL), { SHUTTERPULSE_KV: kv });
  assert.equal(res.status, 200);
  const body = await res.json();
  assertR2Invariants(body);

  assert.equal(body.all.decrypted, 7);
  assert.equal(body.all.total, 13);
  assert.equal(body.all.passRatePct, 53.85);
  assert.equal(body.outage.decrypted, 0);
  assert.equal(body.outage.total, 6);
  assert.equal(body.outage.pollStalls, 6);
  assert.equal(body.outage.passRatePct, 0);
  assert.equal(body.postRecovery.decrypted, 7);
  assert.equal(body.postRecovery.total, 7);
  assert.equal(body.postRecovery.passRatePct, 100);
  assert.equal(body.postRecovery.apiMatched, 7);
  assert.equal(body.continuity.allObservedDecrypted, true);
  assert.equal(body.continuity.trailingPasses, 7);
  assert.equal(body.postRecovery.release.p50Ms, 6287);
  assert.equal(body.postRecovery.release.p90Ms, 13328);
  assert.equal(body.postRecovery.release.p99Ms, 13328);
  assert.equal(body.postRecovery.release.medianMs, 6287);
  assert.equal(body.postRecovery.release.maxMs, 13328);
  assert.equal(body.postRecovery.release.atOrAbove30s, 0);
  assert.equal(body.comparison.state, 'observed');
  assert.equal(body.comparison.medianDeltaMs, -113);
  assert.equal(body.comparison.maxDeltaMs, -1472);
  assert.equal(harness.fetchCalled, 0);
});

test('07 · even sample separates rank from median', async () => {
  const dec8 = Date.parse('2026-12-08T00:00:00.000Z');
  const postDelays = [5712, 5866, 6008, 6287, 7273, 11876, 13328];
  const rows = [
    ...Array.from({ length: 6 }, (_, i) => makeR2Fail(`out-${i}`, r2Ts(i, dec8), 'poll_decryption_key')),
    ...postDelays.map((ms, i) => makeR2Pass(`post-${i}`, r2Ts(i), ms)),
    makeR2Pass('post-7', '2026-12-16T12:00:00.000Z', 5992),
  ];
  const kv = createTrackedKV({ [KV_KEYS.CANARY_HISTORY]: JSON.stringify(rows) });
  const harness = createR2Worker();

  const res = await harness.worker.fetch(new Request(R2_URL), { SHUTTERPULSE_KV: kv });
  assert.equal(res.status, 200);
  const body = await res.json();
  assertR2Invariants(body);

  assert.equal(body.all.decrypted, 8);
  assert.equal(body.all.total, 14);
  assert.equal(body.all.passRatePct, 57.14);
  assert.equal(body.postRecovery.decrypted, 8);
  assert.equal(body.postRecovery.total, 8);
  assert.equal(body.continuity.trailingPasses, 8);
  assert.equal(body.continuity.allObservedDecrypted, true);
  assert.equal(body.postRecovery.release.p50Ms, 6008);
  assert.equal(body.postRecovery.release.medianMs, 6147.5);
  assert.equal(body.postRecovery.release.p90Ms, 13328);
  assert.equal(body.postRecovery.release.p99Ms, 13328);
  assert.equal(body.postRecovery.release.maxMs, 13328);
  assert.equal(body.comparison.medianDeltaMs, -252.5);
  assert.equal(body.comparison.maxDeltaMs, -1472);
  assert.equal(body.benchmark.medianMs, 6400);
  assert.equal(body.benchmark.maxMs, 14800);
  assert.equal(body.benchmark.issueP50Ms, 6370);
  assert.equal(harness.fetchCalled, 0);
});

test('08 · nearest rank and exact threshold', async () => {
  const delays = [30001, 4000, 0, 29999, 1000, 6000, 30000, 2000, 5000, 3000];
  const rows = delays.map((ms, i) => makeR2Pass(`d-${i}`, r2Ts(i), ms));
  const kv = createTrackedKV({ [KV_KEYS.CANARY_HISTORY]: JSON.stringify(rows) });
  const harness = createR2Worker();

  const res = await harness.worker.fetch(new Request(R2_URL), { SHUTTERPULSE_KV: kv });
  assert.equal(res.status, 200);
  const body = await res.json();
  assertR2Invariants(body);

  assert.equal(body.postRecovery.release.n, 10);
  assert.equal(body.postRecovery.release.p50Ms, 4000);
  assert.equal(body.postRecovery.release.medianMs, 4500);
  assert.equal(body.postRecovery.release.p90Ms, 30000);
  assert.equal(body.postRecovery.release.p99Ms, 30001);
  assert.equal(body.postRecovery.release.atOrAbove30s, 2);

  // Single 0ms sub-case
  const kvZero = createTrackedKV({
    [KV_KEYS.CANARY_HISTORY]: JSON.stringify([makeR2Pass('zero-only', r2Ts(0), 0)]),
  });
  const resZero = await harness.worker.fetch(new Request(R2_URL), { SHUTTERPULSE_KV: kvZero });
  assert.equal(resZero.status, 200);
  const zeroBody = await resZero.json();
  assertR2Invariants(zeroBody);
  assert.equal(zeroBody.postRecovery.release.p50Ms, 0);
  assert.equal(zeroBody.postRecovery.release.p90Ms, 0);
  assert.equal(zeroBody.postRecovery.release.p99Ms, 0);
  assert.equal(zeroBody.postRecovery.release.medianMs, 0);
  assert.equal(zeroBody.postRecovery.release.maxMs, 0);
  assert.equal(zeroBody.postRecovery.release.atOrAbove30s, 0);
  assert.equal(zeroBody.comparison.medianDeltaMs, -6400);
  assert.equal(zeroBody.comparison.maxDeltaMs, -14800);
  assert.equal(harness.fetchCalled, 0);
});

test('09 · recovery streak is a suffix', async () => {
  const baseRows = [
    makeR2Pass('r-3', r2Ts(3), 6400, { api_decrypt_commitment_match: false }),
    makeR2Pass('r-0', r2Ts(0), 6100),
    makeR2Pass('r-2', r2Ts(2), 6200),
    makeR2Fail('r-1', r2Ts(1), 'register_identity'),
  ];
  const harness = createR2Worker();

  const kv1 = createTrackedKV({ [KV_KEYS.CANARY_HISTORY]: JSON.stringify(baseRows) });
  const res1 = await harness.worker.fetch(new Request(R2_URL), { SHUTTERPULSE_KV: kv1 });
  assert.equal(res1.status, 200);
  const body1 = await res1.json();
  assertR2Invariants(body1);

  assert.equal(body1.postRecovery.decrypted, 3);
  assert.equal(body1.postRecovery.total, 4);
  assert.equal(body1.postRecovery.passRatePct, 75);
  assert.equal(body1.postRecovery.apiMatched, 2);
  assert.equal(body1.continuity.trailingPasses, 2);
  assert.equal(body1.continuity.allObservedDecrypted, false);

  const kv2 = createTrackedKV({
    [KV_KEYS.CANARY_HISTORY]: JSON.stringify([
      ...baseRows,
      makeR2Fail('r-4', r2Ts(4), 'decrypt', 6500),
    ]),
  });
  const res2 = await harness.worker.fetch(new Request(R2_URL), { SHUTTERPULSE_KV: kv2 });
  assert.equal(res2.status, 200);
  const body2 = await res2.json();
  assertR2Invariants(body2);

  assert.equal(body2.postRecovery.decrypted, 3);
  assert.equal(body2.postRecovery.total, 5);
  assert.equal(body2.continuity.trailingPasses, 0);
  assert.equal(body2.postRecovery.release.n, 4);
  assert.equal(body2.postRecovery.postKeyFailures, 1);
  assert.equal(body2.postRecovery.pollStalls, 0);
  assert.equal(harness.fetchCalled, 0);
});

test('10 · missing times never invent a release', async () => {
  const omitted = makeR2Pass('m-4', r2Ts(4), 6000);
  delete omitted.key_release_delay_ms;
  const rows = [
    makeR2Pass('m-0', r2Ts(0), null),
    makeR2Pass('m-1', r2Ts(1), -1),
    makeR2Pass('m-2', r2Ts(2), '6400'),
    makeR2Pass('m-3', r2Ts(3), 1.5),
    omitted,
  ];
  const kv = createTrackedKV({ [KV_KEYS.CANARY_HISTORY]: JSON.stringify(rows) });
  const harness = createR2Worker();

  const res = await harness.worker.fetch(new Request(R2_URL), { SHUTTERPULSE_KV: kv });
  assert.equal(res.status, 200);
  const body = await res.json();
  assertR2Invariants(body);

  assert.equal(body.postRecovery.decrypted, 5);
  assert.equal(body.postRecovery.total, 5);
  assert.equal(body.continuity.allObservedDecrypted, true);
  assert.equal(body.history.state, 'partial');
  assert.equal(body.postRecovery.release.n, 0);
  assert.equal(body.postRecovery.release.untimed, 5);
  assert.equal(body.postRecovery.release.p50Ms, null);
  assert.equal(body.postRecovery.release.p90Ms, null);
  assert.equal(body.postRecovery.release.p99Ms, null);
  assert.equal(body.postRecovery.release.medianMs, null);
  assert.equal(body.postRecovery.release.maxMs, null);
  assert.equal(body.comparison.state, 'no_timed_releases');
  assert.equal(body.comparison.medianDeltaMs, null);
  assert.equal(body.comparison.maxDeltaMs, null);

  // Direct pure-function check for NaN and Infinity (JSON.stringify would coerce them to null)
  const pureReport = buildR2EvidenceReport(
    [
      makeR2Pass('nan-1', r2Ts(0), Number.NaN),
      makeR2Pass('inf-1', r2Ts(1), Number.POSITIVE_INFINITY),
      makeR2Pass('ninf-1', r2Ts(2), Number.NEGATIVE_INFINITY),
    ],
    R2_FIXED_NOW_MS,
  );
  assertR2Invariants(pureReport);
  assert.equal(pureReport.postRecovery.decrypted, 3);
  assert.equal(pureReport.postRecovery.release.n, 0);
  assert.equal(pureReport.postRecovery.release.untimed, 3);
  assert.equal(pureReport.continuity.allObservedDecrypted, true);
  assert.equal(pureReport.history.state, 'partial');
  assert.equal(harness.fetchCalled, 0);
});

test('11 · identity conflicts and invalid rows', async () => {
  const harness = createR2Worker();

  const rows = [
    makeR2Pass('A', r2Ts(0), 6000),
    makeR2Pass('A', r2Ts(0), 6000),
    makeR2Pass('B', r2Ts(1), 6500),
    makeR2Fail('B', r2Ts(1), 'decrypt', 6500),
    makeR2Pass('bad-time', '2026-02-30T00:00:00Z', 6000),
    makeR2Pass('future-time', '2026-12-16T18:00:00.001Z', 6000),
    makeR2Pass('other-net', r2Ts(2), 6000, { network: 'mainnet' }),
  ];
  const kv1 = createTrackedKV({ [KV_KEYS.CANARY_HISTORY]: JSON.stringify(rows) });
  const res1 = await harness.worker.fetch(new Request(R2_URL), { SHUTTERPULSE_KV: kv1 });
  assert.equal(res1.status, 200);
  const body1 = await res1.json();
  assertR2Invariants(body1);

  assert.equal(body1.history.rowsRead, 7);
  assert.equal(body1.history.duplicateRows, 1);
  assert.equal(body1.history.excludedRows, 5);
  assert.equal(body1.runs.length, 1);
  assert.equal(body1.history.state, 'partial');
  assert.equal(body1.postRecovery.decrypted, 1);
  assert.equal(body1.postRecovery.total, 1);
  assert.equal(body1.continuity.allObservedDecrypted, null);
  assert.equal(body1.comparison.state, 'partial');

  // Excluded-only rows -> no_eligible
  const kvOnlyExcluded = createTrackedKV({
    [KV_KEYS.CANARY_HISTORY]: JSON.stringify([
      makeR2Pass('bad-1', '2026-12-12T24:00:00Z', 6000),
      makeR2Pass('bad-2', '2026-12-12T00:00:60Z', 6000),
      makeR2Pass('bad-3', '2026-12-12T00:00:00', 6000),
      makeR2Pass('bad-4', '2026-12-12T00:00:00+14:01', 6000),
    ]),
  });
  const resExcl = await harness.worker.fetch(new Request(R2_URL), { SHUTTERPULSE_KV: kvOnlyExcluded });
  assert.equal(resExcl.status, 200);
  const bodyExcl = await resExcl.json();
  assertR2Invariants(bodyExcl);
  assert.equal(bodyExcl.history.state, 'no_eligible');
  assert.equal(bodyExcl.runs.length, 0);

  // Same timestamp, distinct IDs A (fail) and B (pass) -> UTF-16 order puts A before B, trailingPasses 1
  const sameTime = r2Ts(10);
  const kvTie = createTrackedKV({
    [KV_KEYS.CANARY_HISTORY]: JSON.stringify([
      makeR2Pass('B', sameTime, 6100),
      makeR2Fail('A', sameTime, 'register_identity'),
    ]),
  });
  const resTie = await harness.worker.fetch(new Request(R2_URL), { SHUTTERPULSE_KV: kvTie });
  assert.equal(resTie.status, 200);
  const bodyTie = await resTie.json();
  assertR2Invariants(bodyTie);
  assert.equal(bodyTie.runs[0].outcome, 'register_identity');
  assert.equal(bodyTie.runs[1].outcome, 'decrypted');
  assert.equal(bodyTie.continuity.trailingPasses, 1);
  assert.equal(harness.fetchCalled, 0);
});

test('12 · inconsistent pass is unknown', async () => {
  const harness = createR2Worker();
  const baseRows = [
    makeR2Pass('u-1', r2Ts(0), 6100, { plaintext_match: false }),
    makeR2Pass('u-2', r2Ts(1), 6400, { api_decrypt_commitment_match: false }),
  ];

  const kv1 = createTrackedKV({ [KV_KEYS.CANARY_HISTORY]: JSON.stringify(baseRows) });
  const res1 = await harness.worker.fetch(new Request(R2_URL), { SHUTTERPULSE_KV: kv1 });
  assert.equal(res1.status, 200);
  const body1 = await res1.json();
  assertR2Invariants(body1);

  assert.equal(body1.postRecovery.total, 2);
  assert.equal(body1.postRecovery.unknown, 1);
  assert.equal(body1.postRecovery.decrypted, 1);
  assert.equal(body1.postRecovery.apiMatched, 0);
  assert.equal(body1.postRecovery.passRatePct, 50);
  assert.equal(body1.continuity.trailingPasses, 1);
  assert.equal(body1.continuity.allObservedDecrypted, null);
  assert.equal(body1.postRecovery.release.n, 1);
  assert.equal(body1.postRecovery.release.p50Ms, 6400);
  assert.equal(body1.postRecovery.release.p90Ms, 6400);
  assert.equal(body1.postRecovery.release.p99Ms, 6400);
  assert.equal(body1.postRecovery.release.medianMs, 6400);
  assert.equal(body1.postRecovery.release.maxMs, 6400);
  assert.equal(body1.comparison.medianDeltaMs, 0);
  assert.equal(body1.comparison.maxDeltaMs, -8400);

  // Adding a known failure makes continuity.allObservedDecrypted false
  const kv2 = createTrackedKV({
    [KV_KEYS.CANARY_HISTORY]: JSON.stringify([
      ...baseRows,
      makeR2Fail('u-3', r2Ts(2), 'register_identity'),
    ]),
  });
  const res2 = await harness.worker.fetch(new Request(R2_URL), { SHUTTERPULSE_KV: kv2 });
  assert.equal(res2.status, 200);
  const body2 = await res2.json();
  assertR2Invariants(body2);
  assert.equal(body2.continuity.allObservedDecrypted, false);
  assert.equal(harness.fetchCalled, 0);
});

test('13 · bounded and scrubbed evidence', async () => {
  const secretRunId = 'SECRET_RUN_ID_MARKER_';
  const secretIdentity = '0x' + 'cc'.repeat(32);
  const secretErr = 'SECRET_ERROR_LOG_9911';
  const secretExtra = 'SECRET_EXTRA_FIELD_7722';
  const upperHexHash = '0x' + 'AB'.repeat(32);

  const rows = Array.from({ length: 48 }, (_, i) =>
    makeR2Pass(`${secretRunId}${String(i).padStart(2, '0')}`, r2Ts(i), (i + 1) * 1000, {
      identity: secretIdentity,
      sanitized_error: secretErr,
      extra_secret_prop: secretExtra,
      tx_hash: i === 0 ? 'not-a-valid-hash' : i === 1 ? upperHexHash : '0x' + '12'.repeat(32),
    }),
  );

  const kv = createTrackedKV({ [KV_KEYS.CANARY_HISTORY]: JSON.stringify(rows) });
  const harness = createR2Worker();

  const res = await harness.worker.fetch(new Request(R2_URL), { SHUTTERPULSE_KV: kv });
  assert.equal(res.status, 200);
  const rawText = await res.text();
  assert.equal(rawText.includes(secretRunId), false);
  assert.equal(rawText.includes(secretIdentity), false);
  assert.equal(rawText.includes(secretErr), false);
  assert.equal(rawText.includes(secretExtra), false);

  const body = JSON.parse(rawText);
  assertR2Invariants(body);
  assert.equal(body.history.atCapacity, true);
  assert.equal(body.history.rowsRead, 48);
  assert.equal(body.all.total, 48);
  assert.equal(body.postRecovery.total, 48);
  assert.equal(body.postRecovery.decrypted, 48);
  assert.equal(body.outage.total, 0);
  assert.equal(body.outage.passRatePct, null);
  assert.equal(body.postRecovery.release.p50Ms, 24000);
  assert.equal(body.postRecovery.release.p90Ms, 44000);
  assert.equal(body.postRecovery.release.p99Ms, 48000);
  assert.equal(body.postRecovery.release.medianMs, 24500);
  assert.equal(body.postRecovery.release.atOrAbove30s, 19);

  const expectedKeys = ['startedAt', 'eon', 'txHash', 'outcome', 'apiMatched', 'releaseMs'];
  for (const row of body.runs) {
    assert.deepEqual(Object.keys(row), expectedKeys);
  }
  assert.equal(body.runs[0].txHash, null);
  assert.equal(body.runs[1].txHash, upperHexHash.toLowerCase());
  assert.equal(harness.fetchCalled, 0);
});

test('14 · method isolation and SLA regression', async () => {
  const kv = createTrackedKV({
    [KV_KEYS.CANARY_HISTORY]: JSON.stringify([makeR2Pass('sla-reg-1', r2Ts(0), 6000)]),
  });
  const harness = createR2Worker();
  const env = { SHUTTERPULSE_KV: kv };

  // OPTIONS -> 204, 0 KV reads
  const optRes = await harness.worker.fetch(new Request(R2_URL, { method: 'OPTIONS' }), env);
  assert.equal(optRes.status, 204);
  assert.equal(await optRes.text(), '');
  assert.equal(optRes.headers.get('access-control-allow-origin'), '*');

  // HEAD -> 405, empty body, Allow: GET, OPTIONS, no-store, no attachment, 0 KV reads
  const headRes = await harness.worker.fetch(new Request(R2_URL, { method: 'HEAD' }), env);
  assert.equal(headRes.status, 405);
  assert.equal(await headRes.text(), '');
  assert.equal(headRes.headers.get('allow'), 'GET, OPTIONS');
  assert.equal(headRes.headers.get('cache-control'), 'no-store');
  assert.equal(headRes.headers.get('content-disposition'), null);

  // POST -> 405, JSON METHOD_NOT_ALLOWED, Allow: GET, OPTIONS, no-store, no attachment, 0 KV reads
  const postRes = await harness.worker.fetch(new Request(R2_URL, { method: 'POST' }), env);
  assert.equal(postRes.status, 405);
  assert.equal(postRes.headers.get('allow'), 'GET, OPTIONS');
  assert.equal(postRes.headers.get('cache-control'), 'no-store');
  assert.equal(postRes.headers.get('content-disposition'), null);
  const postBody = await postRes.json();
  assert.equal(postBody.ok, false);
  assert.equal(postBody.error.code, 'METHOD_NOT_ALLOWED');
  assert.equal(postBody.error.message, 'Use GET for R2 evidence.');

  // Near-miss paths -> 404, 0 KV reads
  for (const wrongUrl of [
    `${R2_URL}/`,
    'https://pulse.test/api/report/R2-evidence.json',
    'https://pulse.test/api/report/r2-evidence',
  ]) {
    const wrongRes = await harness.worker.fetch(new Request(wrongUrl), env);
    assert.equal(wrongRes.status, 404);
    const wrongBody = await wrongRes.json();
    assert.equal(wrongBody.error.code, 'NOT_FOUND');
  }

  assert.equal(kv.getCalls.length, 0);

  // Existing SLA JSON & CSV export remain unchanged
  const slaJsonRes = await harness.worker.fetch(new Request('https://pulse.test/api/export/sla?format=json'), env);
  assert.equal(slaJsonRes.status, 200);
  assert.equal(
    slaJsonRes.headers.get('content-disposition'),
    'attachment; filename="shutterpulse-sla-export.json"',
  );
  const slaJson = await slaJsonRes.json();
  assert.equal(slaJson.schemaVersion, 'shutterpulse-sla-v1');
  assert.equal(slaJson.recentCanaries.length, 1);

  const slaCsvRes = await harness.worker.fetch(new Request('https://pulse.test/api/export/sla?format=csv'), env);
  assert.equal(slaCsvRes.status, 200);
  assert.equal(
    slaCsvRes.headers.get('content-disposition'),
    'attachment; filename="shutterpulse-sla-export.csv"',
  );
  const slaCsv = await slaCsvRes.text();
  assert.ok(slaCsv.startsWith('schema_version,record_type,date_or_timestamp,'));
  assert.equal(harness.fetchCalled, 0);
});

test('Scheduled cron optional GitHub canary dispatch only runs when token secret is configured and canary is stale', async () => {
  const kv = createMemoryKV();
  const { fetchImpl, calls } = createMockFetch({
    handler: async (url) => {
      if (url.includes('api.github.com/repos/')) {
        return new Response(null, { status: 204 });
      }
      return null;
    },
  });
  let fakeNow = Date.parse('2026-12-09T07:00:00.000Z');
  const worker = createWorkerHandler({ fetchImpl, nowMs: () => fakeNow });

  // Without secret -> zero GitHub calls
  await worker.scheduled({ cron: '*/15 * * * *', scheduledTime: fakeNow, noRetry() {} }, { SHUTTERPULSE_KV: kv });
  assert.equal(calls.filter((c) => c.url.includes('api.github.com')).length, 0);

  // With secret & no canary -> dispatches once
  const envWithToken = {
    SHUTTERPULSE_KV: kv,
    CANARY_INGEST_SECRET: 'tok',
    GH_CANARY_DISPATCH_TOKEN: 'ghp_test_secret',
  };
  await worker.scheduled({ cron: '*/15 * * * *', scheduledTime: fakeNow, noRetry() {} }, envWithToken);
  assert.equal(calls.filter((c) => c.url.includes('api.github.com')).length, 1);

  // Ingest fresh canary -> next scheduled tick must NOT duplicate dispatch
  await worker.fetch(
    new Request('https://pulse.test/api/canary/ingest', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
      body: JSON.stringify(makeCanaryPayload({ run_id: 'fresh-1', timestamp: '2026-12-09T06:50:00.000Z' })),
    }),
    envWithToken,
  );
  await worker.scheduled({ cron: '*/15 * * * *', scheduledTime: fakeNow, noRetry() {} }, envWithToken);
  assert.equal(calls.filter((c) => c.url.includes('api.github.com')).length, 1);
});
