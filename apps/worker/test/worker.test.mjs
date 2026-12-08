import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkerHandler, constantTimeEqual } from '../dist/index.js';
import { MIN_EFFECTIVE_GAS_PRICE_WEI, probeSignerBalance } from '../dist/probes.js';
import {
  KV_KEYS,
  MAX_CANARY_HISTORY,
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
