import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import {
  DEFAULT_DRAFT_PATH,
  EXPECTED_PAYMENT_ADDRESS,
  EXPLORER_TX_BASE,
  OUTAGE_END_ISO,
  OUTAGE_START_ISO,
  OVERVIEW_URL,
  R2_EVIDENCE_URL,
  countSeedGovWords,
  main,
  renderMarkdown,
  validateAndSummarize,
  validateDraftDocument,
} from './refresh-r2-draft-stats.mjs';

const FIXED_NOW_ISO = '2026-12-17T07:57:07.000Z';
const FIXED_NOW_MS = Date.parse(FIXED_NOW_ISO);

const BASE_16_RUNS = [
  // 6 outage polls (Dec 8-11 UTC, <= 2026-12-11T23:00:00.000Z)
  {
    startedAt: '2026-12-08T09:17:00.000Z',
    eon: 16,
    txHash: '0xf1608efb8079d0ff9b7fcc9c8b8c4539def0ca16a155befa257055ad78cf50bc',
    outcome: 'poll_decryption_key',
    apiMatched: false,
    releaseMs: null,
  },
  {
    startedAt: '2026-12-09T03:17:00.000Z',
    eon: 16,
    txHash: '0xcb061ceeadfa514925d497bfc2231fc7321bda9d2b009ab1de8a57e8f1dbec80',
    outcome: 'poll_decryption_key',
    apiMatched: false,
    releaseMs: null,
  },
  {
    startedAt: '2026-12-09T18:17:00.000Z',
    eon: 16,
    txHash: '0xfb10dd4b74196e5c0cd3e025ef38cffad97d4e48769bccdb64123bee6ddbe40f',
    outcome: 'poll_decryption_key',
    apiMatched: false,
    releaseMs: null,
  },
  {
    startedAt: '2026-12-10T07:17:00.000Z',
    eon: 16,
    txHash: '0xdfda4d43b26ea0d6585ec64d5198ed673380d7df1d092eee998c150abbcb0ebb',
    outcome: 'poll_decryption_key',
    apiMatched: false,
    releaseMs: null,
  },
  {
    startedAt: '2026-12-10T21:17:00.000Z',
    eon: 16,
    txHash: '0x956fd51204af0ebac6e19c5b3729b969e47f4044df2f266e40b9bce7a2a14ba5',
    outcome: 'poll_decryption_key',
    apiMatched: false,
    releaseMs: null,
  },
  {
    startedAt: '2026-12-11T05:54:26.888Z',
    eon: 16,
    txHash: '0x65ae44013534e57a35bf025e3146d6012850744033079c65d9d28f3fae5f11c1',
    outcome: 'poll_decryption_key',
    apiMatched: false,
    releaseMs: null,
  },
  // 10 post-recovery decrypted runs (> 2026-12-11T23:00:00.000Z)
  {
    startedAt: '2026-12-11T23:31:40.639Z',
    eon: 16,
    txHash: '0xf13eaf798ef41d953a1211f22115896c16533c0354e0e99d8b5121de4eb4298f',
    outcome: 'decrypted',
    apiMatched: true,
    releaseMs: 6287,
  },
  {
    startedAt: '2026-12-12T12:17:00.000Z',
    eon: 16,
    txHash: '0x366073b4f0e39dc170210a0218594041f8af1298b80413884e368810398c7422',
    outcome: 'decrypted',
    apiMatched: true,
    releaseMs: 5712,
  },
  {
    startedAt: '2026-12-13T04:17:00.000Z',
    eon: 16,
    txHash: '0xbb187d47948a692dda2be7802cb818077fe39f0333595290f995e53ae77ea79e',
    outcome: 'decrypted',
    apiMatched: true,
    releaseMs: 7273,
  },
  {
    startedAt: '2026-12-13T20:17:00.000Z',
    eon: 16,
    txHash: '0xc39117631e388fa9c52c1ded64ed64c1b061f60642408195f74782655769a5af',
    outcome: 'decrypted',
    apiMatched: true,
    releaseMs: 6008,
  },
  {
    startedAt: '2026-12-14T11:17:00.000Z',
    eon: 16,
    txHash: '0xa2bd9f95ba6885869e95b1ee5875e66f0ef791f181df734c18922f0729e0dff7',
    outcome: 'decrypted',
    apiMatched: true,
    releaseMs: 13328,
  },
  {
    startedAt: '2026-12-15T02:17:00.000Z',
    eon: 16,
    txHash: '0x1fb9144fc0f57beb904400440971b211659f581bd94018e05533b9b52bbc35fc',
    outcome: 'decrypted',
    apiMatched: true,
    releaseMs: 5866,
  },
  {
    startedAt: '2026-12-15T18:17:00.000Z',
    eon: 16,
    txHash: '0x5daa9736fdb3ebf0e065fb3c9f6f0e8772ff7d272ed269d30a9adb2595cdb9d4',
    outcome: 'decrypted',
    apiMatched: true,
    releaseMs: 11876,
  },
  {
    startedAt: '2026-12-16T09:17:00.000Z',
    eon: 16,
    txHash: '0xbffc5f602f712b82f22e74220d6adc3ae57970120028e7c8ac2c7de592c6ac1c',
    outcome: 'decrypted',
    apiMatched: true,
    releaseMs: 5992,
  },
  {
    startedAt: '2026-12-16T21:17:00.000Z',
    eon: 16,
    txHash: '0x0632cdc10026c067b160cf0dd6e183e5fa86bec49fb356c62bba8657b2608512',
    outcome: 'decrypted',
    apiMatched: true,
    releaseMs: 6035,
  },
  {
    startedAt: '2026-12-17T03:16:16.104Z',
    eon: 16,
    txHash: '0x60016f200ffe20453bde273d2199990f1d5838daa508e9f5c9752909298763e4',
    outcome: 'decrypted',
    apiMatched: true,
    releaseMs: 11074,
  },
];

function makeHexHash(seed) {
  return `0x${String(seed).padStart(64, 'a')}`;
}

function buildCohortFixture(rows) {
  let decrypted = 0;
  let apiMatched = 0;
  let preKeyFailures = 0;
  let pollStalls = 0;
  let postKeyFailures = 0;
  let unknown = 0;
  const times = [];

  for (const r of rows) {
    if (r.outcome === 'decrypted') {
      decrypted++;
      if (r.apiMatched) apiMatched++;
    } else if (['register_identity', 'get_data', 'encrypt'].includes(r.outcome)) {
      preKeyFailures++;
    } else if (r.outcome === 'poll_decryption_key') {
      pollStalls++;
    } else if (['decrypt', 'verify_plaintext'].includes(r.outcome)) {
      postKeyFailures++;
    } else {
      unknown++;
    }
    if (r.releaseMs !== null) times.push(r.releaseMs);
  }

  const total = rows.length;
  const passRatePct = total > 0 ? Math.round((10_000 * decrypted) / total) / 100 : null;
  times.sort((a, b) => a - b);
  const n = times.length;
  const untimed = decrypted + postKeyFailures - n;

  const release =
    n === 0
      ? {
          n: 0,
          untimed,
          p50Ms: null,
          p90Ms: null,
          p99Ms: null,
          medianMs: null,
          maxMs: null,
          atOrAbove30s: 0,
        }
      : {
          n,
          untimed,
          p50Ms: times[Math.ceil((50 * n) / 100) - 1],
          p90Ms: times[Math.ceil((90 * n) / 100) - 1],
          p99Ms: times[Math.ceil((99 * n) / 100) - 1],
          medianMs: times[Math.floor((n - 1) / 2)] + (times[Math.floor(n / 2)] - times[Math.floor((n - 1) / 2)]) / 2,
          maxMs: times[n - 1],
          atOrAbove30s: times.filter((v) => v >= 30_000).length,
        };

  return {
    total,
    decrypted,
    apiMatched,
    preKeyFailures,
    pollStalls,
    postKeyFailures,
    unknown,
    passRatePct,
    release,
  };
}

function buildReportFixture(runs = BASE_16_RUNS, overrides = {}) {
  const startMs = Date.parse(OUTAGE_START_ISO);
  const endMs = Date.parse(OUTAGE_END_ISO);
  const pre = [];
  const out = [];
  const post = [];
  for (const r of runs) {
    const t = Date.parse(r.startedAt);
    if (t < startMs) pre.push(r);
    else if (t <= endMs) out.push(r);
    else post.push(r);
  }

  let trailingPasses = 0;
  for (let i = post.length - 1; i >= 0; i--) {
    if (post[i].outcome === 'decrypted') trailingPasses++;
    else break;
  }

  const postCohort = buildCohortFixture(post);
  const report = {
    schemaVersion: 'shutterpulse-r2-evidence-v1',
    service: 'shutterpulse',
    network: 'chiado',
    generatedAt: '2026-12-17T07:57:06.295Z',
    history: {
      scope: 'retained-canaries',
      capacity: 48,
      rowsRead: runs.length,
      duplicateRows: 0,
      excludedRows: 0,
      atCapacity: runs.length === 48,
      state: 'observed',
    },
    outageWindow: {
      startInclusive: '2026-12-07T00:00:00Z',
      endInclusive: '2026-12-11T23:00:00Z',
    },
    noticeAtMs: 30_000,
    percentileMethod: 'nearest-rank',
    all: buildCohortFixture(runs),
    preOutage: buildCohortFixture(pre),
    outage: buildCohortFixture(out),
    postRecovery: postCohort,
    continuity: {
      scope: 'observed-post-recovery-only',
      firstAt: post[0]?.startedAt ?? null,
      lastAt: post[post.length - 1]?.startedAt ?? null,
      trailingPasses,
      allObservedDecrypted:
        post.length === 0 ? null : postCohort.decrypted === postCohort.total && postCohort.total === trailingPasses,
    },
    runs: runs.map((r) => ({ ...r })),
  };

  return { ...report, ...overrides };
}

function buildOverviewFixture(runs = BASE_16_RUNS, overrides = {}) {
  const latest = runs[runs.length - 1];
  const fromDate = overrides.from_date ?? '2026-12-08';
  const toDate = overrides.to_date ?? '2026-12-17';
  const inWindow = runs.filter((r) => {
    const d = r.startedAt.slice(0, 10);
    return d >= fromDate && d <= toDate;
  });

  const canary = latest
    ? {
        run_id: `run-${runs.length}`,
        timestamp: latest.startedAt,
        network: 'chiado',
        pass: latest.outcome === 'decrypted',
        failed_stage: latest.outcome === 'decrypted' ? null : latest.outcome,
        eon: latest.eon,
        identity: '0x1234',
        tx_hash: latest.txHash,
        lead_sec: 65,
        decryption_timestamp: 1797477441,
        get_data_latency_ms: 120,
        register_latency_ms: 340,
        key_release_delay_ms: latest.releaseMs,
        local_encrypt_ms: 8,
        local_decrypt_ms: latest.outcome === 'decrypted' ? 9 : null,
        plaintext_match: latest.outcome === 'decrypted',
        api_decrypt_commitment_match: latest.apiMatched,
        poll_attempts: 4,
        http_5xx_seen: 0,
        sanitized_error: null,
        crypto_engine: 'pure-js-noble-bls12-381',
      }
    : null;

  const totalPulses = overrides.total_pulse_samples ?? 834;
  const healthyPulses = overrides.chiado_healthy_samples ?? 814;
  const uptimePct =
    overrides.chiado_uptime_pct !== undefined
      ? overrides.chiado_uptime_pct
      : Number(((100 * healthyPulses) / totalPulses).toFixed(2));

  const overview = {
    ok: overrides.ok !== undefined ? overrides.ok : true,
    generated_at: overrides.generated_at ?? '2026-12-17T07:57:06.340Z',
    data: {
      effective_status: 'operational',
      pulse: {
        timestamp: overrides.pulseTimestamp ?? '2026-12-17T07:45:17.956Z',
        overall_status: 'operational',
        chiado_eon: 16,
        probes: [],
        malformed_400_bug_present: true,
        docs_slash_404_present: true,
        signer_balances: null,
      },
      canary: overrides.canary !== undefined ? overrides.canary : canary,
      sla_cumulative:
        overrides.sla_cumulative !== undefined
          ? overrides.sla_cumulative
          : {
              days_tracked: overrides.days_tracked ?? 10,
              from_date: fromDate,
              to_date: toDate,
              total_pulse_samples: totalPulses,
              chiado_healthy_samples: healthyPulses,
              chiado_5xx_samples: overrides.chiado_5xx_samples ?? 21,
              chiado_uptime_pct: uptimePct,
              total_canary_runs: overrides.total_canary_runs ?? inWindow.length,
              canary_decrypted_runs:
                overrides.canary_decrypted_runs ??
                inWindow.filter((r) => r.outcome === 'decrypted').length,
              canary_stalled_runs:
                overrides.canary_stalled_runs ??
                inWindow.filter((r) => r.outcome === 'poll_decryption_key').length,
              b2_confirmed_count: overrides.b2_confirmed_count ?? 819,
              b2_inconclusive_count: overrides.b2_inconclusive_count ?? 15,
            },
    },
  };

  return overview;
}

function makeJsonResponse(body, { status = 200, url = '', headers = {} } = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const headerMap = new Headers({
    'content-type': 'application/json; charset=utf-8',
    ...headers,
  });
  return {
    status,
    url,
    headers: headerMap,
    text: async () => text,
  };
}

function makePairFetch(R, O, { rOpts = {}, oOpts = {}, calls = null } = {}) {
  return async (url, init) => {
    if (calls) calls.push({ url, init });
    if (url === R2_EVIDENCE_URL) {
      return makeJsonResponse(R, {
        status: 200,
        url: R2_EVIDENCE_URL,
        headers: { 'cache-control': 'no-store' },
        ...rOpts,
      });
    }
    if (url === OVERVIEW_URL) {
      return makeJsonResponse(O, {
        status: 200,
        url: OVERVIEW_URL,
        headers: { 'cache-control': 'public, max-age=30' },
        ...oOpts,
      });
    }
    throw new Error(`Unexpected URL requested: ${url}`);
  };
}

describe('refresh-r2-draft-stats — 12 regression tests (§6)', () => {
  it('01: renders exact Dec 17 07:57 16-row fixture, median 6,161 ms (never 6,035), and all 16 full URLs', async () => {
    const R = buildReportFixture(BASE_16_RUNS);
    const O = buildOverviewFixture(BASE_16_RUNS);
    const res = await main([], {
      fetchImpl: makePairFetch(R, O),
      now: () => FIXED_NOW_MS,
      sleepImpl: async () => {},
    });

    assert.equal(res.exitCode, 0);
    assert.equal(res.stderr, '');
    const out = res.stdout.trim();

    assert.match(out, /Report at 2026-12-17T07:57:06\.295Z\. Overview at 2026-12-17T07:57:06\.340Z\. Latest run started 2026-12-17T03:16:16\.104Z\./);
    assert.match(out, /10\/16 retained runs decrypted\./);
    assert.match(out, /During the outage window, 6\/6 stopped at key polling\./);
    assert.match(out, /After the December 11 23:00 UTC cutoff, 10\/10 decrypted locally, with 10 API matches\./);
    assert.match(out, /Across 10 observed releases after that cutoff, the median wait was 6,161 ms, the longest 13,328 ms and 0\/10 reached 30 seconds\./);
    assert.doesNotMatch(out, /median wait was 6,035 ms/);
    assert.match(out, /December 8–17 UTC through 07:45:17\.956 UTC\. Encryption-data checks passed 814\/834 \(97\.60%\)\. 21 samples included a Chiado 5xx and may overlap\. Invalid-trigger probes found 819 multi-JSON 400 responses and 15 inconclusive results\./);

    for (const row of BASE_16_RUNS) {
      assert.ok(out.includes(`${EXPLORER_TX_BASE}${row.txHash}`), `missing tx URL ${row.txHash}`);
    }
  });

  it('02: 11th post-recovery run at 30,000 ms (and 29,999 / 30,001 boundary)', async () => {
    const extraTx = makeHexHash(17);
    const runAt = (releaseMs) => {
      const runs = [
        ...BASE_16_RUNS,
        {
          startedAt: '2026-12-17T05:17:00.000Z',
          eon: 16,
          txHash: extraTx,
          outcome: 'decrypted',
          apiMatched: true,
          releaseMs,
        },
      ];
      const R = buildReportFixture(runs);
      const O = buildOverviewFixture(runs);
      const summary = validateAndSummarize(R, O, FIXED_NOW_MS);
      return { summary, md: renderMarkdown(summary) };
    };

    const at30k = runAt(30_000);
    assert.equal(at30k.summary.all.decrypted, 11);
    assert.equal(at30k.summary.all.total, 17);
    assert.equal(at30k.summary.postRecovery.decrypted, 11);
    assert.equal(at30k.summary.postRecovery.total, 11);
    assert.equal(at30k.summary.postRecovery.release.atOrAbove30s, 1);
    assert.equal(at30k.summary.postRecovery.release.medianMs, 6287);
    assert.match(at30k.md, /11\/17 retained runs decrypted\./);
    assert.match(at30k.md, /11\/11 decrypted locally, with 11 API matches\./);
    assert.match(at30k.md, /median wait was 6,287 ms, the longest 30,000 ms and 1\/11 reached 30 seconds\./);
    assert.ok(at30k.md.includes(`[17·30000](${EXPLORER_TX_BASE}${extraTx})`));

    const below30k = runAt(29_999);
    assert.equal(below30k.summary.postRecovery.release.atOrAbove30s, 0);
    assert.match(below30k.md, /0\/11 reached 30 seconds\./);

    const above30k = runAt(30_001);
    assert.equal(above30k.summary.postRecovery.release.atOrAbove30s, 1);
    assert.match(above30k.md, /1\/11 reached 30 seconds\./);
  });

  it('03: post-recovery poll stall + 8,000 ms decrypt failure exposes both stages and trailingPasses=0', () => {
    const runs = [
      ...BASE_16_RUNS,
      {
        startedAt: '2026-12-17T04:17:00.000Z',
        eon: 16,
        txHash: makeHexHash(17),
        outcome: 'poll_decryption_key',
        apiMatched: false,
        releaseMs: null,
      },
      {
        startedAt: '2026-12-17T05:17:00.000Z',
        eon: 16,
        txHash: makeHexHash(18),
        outcome: 'decrypt',
        apiMatched: false,
        releaseMs: 8000,
      },
    ];
    const R = buildReportFixture(runs);
    const O = buildOverviewFixture(runs);
    const summary = validateAndSummarize(R, O, FIXED_NOW_MS);
    const md = renderMarkdown(summary);

    assert.equal(summary.postRecovery.decrypted, 10);
    assert.equal(summary.postRecovery.total, 12);
    assert.equal(summary.postRecovery.release.n, 11);
    assert.equal(summary.continuity.trailingPasses, 0);
    assert.equal(summary.continuity.allObservedDecrypted, false);

    assert.match(md, /10\/12 decrypted locally, with 10 API matches\./);
    assert.match(md, /Across 11 observed releases/);
    assert.match(md, /poll_decryption_key/);
    assert.match(md, /decrypt/);
    assert.match(md, /\[17·poll\]/);
    assert.match(md, /\[18·decrypt·8000\]/);
    assert.doesNotMatch(md, /12\/12/);
    assert.doesNotMatch(md, /10\/10/);
  });

  it('04: API match false (10/10 local, 9 API), verify_plaintext post-key, and register_identity null tx with 0 links', () => {
    // Part A: 1 decrypted run with apiMatched=false
    const runsApi9 = BASE_16_RUNS.map((r, idx) =>
      idx === 6 ? { ...r, apiMatched: false } : { ...r },
    );
    const summaryA = validateAndSummarize(
      buildReportFixture(runsApi9),
      buildOverviewFixture(runsApi9),
      FIXED_NOW_MS,
    );
    const mdA = renderMarkdown(summaryA);
    assert.equal(summaryA.postRecovery.decrypted, 10);
    assert.equal(summaryA.postRecovery.apiMatched, 9);
    assert.match(mdA, /10\/10 decrypted locally, with 9 API matches\./);
    assert.match(mdA, /\[7·6287·no-api\]/);

    // Part B: verify_plaintext post-key failure + register_identity null tx failure
    const runsMixed = [
      ...BASE_16_RUNS,
      {
        startedAt: '2026-12-17T04:17:00.000Z',
        eon: 16,
        txHash: makeHexHash(17),
        outcome: 'verify_plaintext',
        apiMatched: false,
        releaseMs: 6500,
      },
      {
        startedAt: '2026-12-17T05:17:00.000Z',
        eon: 16,
        txHash: null,
        outcome: 'register_identity',
        apiMatched: false,
        releaseMs: null,
      },
    ];
    const summaryB = validateAndSummarize(
      buildReportFixture(runsMixed),
      buildOverviewFixture(runsMixed),
      FIXED_NOW_MS,
    );
    const mdB = renderMarkdown(summaryB);

    assert.equal(summaryB.postRecovery.postKeyFailures, 1);
    assert.equal(summaryB.postRecovery.preKeyFailures, 1);
    assert.equal(summaryB.postRecovery.total, 12);
    assert.equal(summaryB.postRecovery.release.n, 11);
    assert.match(mdB, /\[17·verify_plaintext·6500\]/);
    assert.match(mdB, /18·register_identity·no tx/);
    // Exactly 17 Blockscout tx links (not 18): 0 links created for the null-tx register_identity run
    const txLinks = mdB.match(/https:\/\/gnosis-chiado\.blockscout\.com\/tx\/0x[0-9a-f]{64}/g) ?? [];
    assert.equal(txLinks.length, 17);
  });

  it('05: exact pre/outage/post boundaries, HOLD on 0 post-recovery, and not-observed when all post-recovery stall', () => {
    const boundaryRuns = [
      {
        startedAt: '2026-12-06T23:59:59.999Z',
        eon: 16,
        txHash: makeHexHash(1),
        outcome: 'decrypted',
        apiMatched: true,
        releaseMs: 5500,
      },
      {
        startedAt: '2026-12-07T00:00:00.000Z',
        eon: 16,
        txHash: makeHexHash(2),
        outcome: 'poll_decryption_key',
        apiMatched: false,
        releaseMs: null,
      },
      {
        startedAt: '2026-12-11T23:00:00.000Z',
        eon: 16,
        txHash: makeHexHash(3),
        outcome: 'poll_decryption_key',
        apiMatched: false,
        releaseMs: null,
      },
      {
        startedAt: '2026-12-11T23:00:00.001Z',
        eon: 16,
        txHash: makeHexHash(4),
        outcome: 'decrypted',
        apiMatched: true,
        releaseMs: 6100,
      },
      {
        startedAt: '2026-12-17T03:00:00.000Z',
        eon: 16,
        txHash: makeHexHash(5),
        outcome: 'decrypted',
        apiMatched: true,
        releaseMs: 6200,
      },
    ];
    const sumBoundary = validateAndSummarize(
      buildReportFixture(boundaryRuns),
      buildOverviewFixture(boundaryRuns, { from_date: '2026-12-06', days_tracked: 12 }),
      FIXED_NOW_MS,
    );
    assert.equal(sumBoundary.preOutage.total, 1);
    assert.equal(sumBoundary.outage.total, 2);
    assert.equal(sumBoundary.postRecovery.total, 2);
    const mdBoundary = renderMarkdown(sumBoundary);
    assert.match(mdBoundary, /Pre-outage, run and outcome —/);

    // 0 post-recovery runs -> HOLD
    const outageOnlyRuns = [
      {
        startedAt: '2026-12-11T23:00:00.000Z',
        eon: 16,
        txHash: makeHexHash(10),
        outcome: 'poll_decryption_key',
        apiMatched: false,
        releaseMs: null,
      },
    ];
    assert.throws(
      () =>
        validateAndSummarize(
          buildReportFixture(outageOnlyRuns, { generatedAt: '2026-12-11T23:05:00.000Z' }),
          buildOverviewFixture(outageOnlyRuns, {
            from_date: '2026-12-11',
            to_date: '2026-12-11',
            days_tracked: 1,
            generated_at: '2026-12-11T23:05:00.000Z',
            pulseTimestamp: '2026-12-11T23:00:00.000Z',
          }),
          Date.parse('2026-12-11T23:05:01.000Z'),
        ),
      /HOLD no_post_recovery/,
    );

    // All post-recovery runs are poll_decryption_key -> 0/N and "not observed"
    const allPostPoll = [
      {
        startedAt: '2026-12-11T05:54:26.888Z',
        eon: 16,
        txHash: makeHexHash(21),
        outcome: 'poll_decryption_key',
        apiMatched: false,
        releaseMs: null,
      },
      {
        startedAt: '2026-12-17T02:00:00.000Z',
        eon: 16,
        txHash: makeHexHash(22),
        outcome: 'poll_decryption_key',
        apiMatched: false,
        releaseMs: null,
      },
      {
        startedAt: '2026-12-17T03:00:00.000Z',
        eon: 16,
        txHash: makeHexHash(23),
        outcome: 'poll_decryption_key',
        apiMatched: false,
        releaseMs: null,
      },
    ];
    const sumPostPoll = validateAndSummarize(
      buildReportFixture(allPostPoll),
      buildOverviewFixture(allPostPoll),
      FIXED_NOW_MS,
    );
    const mdPostPoll = renderMarkdown(sumPostPoll);
    assert.match(mdPostPoll, /0\/2 decrypted locally/);
    assert.match(mdPostPoll, /not observed/);
  });

  it('06: HTTP errors, redirects, HTML fallback, truncated JSON, timeout, wrappers, bad network/schema/cache HOLD with 0 bytes stdout', async () => {
    const validR = buildReportFixture(BASE_16_RUNS);
    const validO = buildOverviewFixture(BASE_16_RUNS);

    const badCases = [
      ['R 404 (never falls back to SLA)', makePairFetch({ ok: false }, validO, { rOpts: { status: 404 } })],
      ['R 503', makePairFetch({ ok: false }, validO, { rOpts: { status: 503 } })],
      ['R 405', makePairFetch({ ok: false }, validO, { rOpts: { status: 405 } })],
      ['O 429', makePairFetch(validR, { ok: false }, { oOpts: { status: 429 } })],
      ['R 302', makePairFetch(validR, validO, { rOpts: { status: 302 } })],
      [
        'R 200 HTML SPA fallback',
        makePairFetch('<!doctype html><html><body>SPA</body></html>', validO, {
          rOpts: { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } },
        }),
      ],
      ['R truncated JSON', makePairFetch('{"schemaVersion":"shutterpulse', validO)],
      [
        'Timeout',
        async () => {
          const e = new Error('aborted');
          e.name = 'TimeoutError';
          throw e;
        },
      ],
      ['R with ok wrapper', makePairFetch({ ok: true, data: validR }, validO)],
      ['O with ok:false', makePairFetch(validR, { ...validO, ok: false })],
      ['R wrong network', makePairFetch({ ...validR, network: 'mainnet' }, validO)],
      ['R wrong schemaVersion', makePairFetch({ ...validR, schemaVersion: 'v999' }, validO)],
      [
        'R missing Cache-Control: no-store',
        makePairFetch(validR, validO, { rOpts: { headers: { 'cache-control': 'public, max-age=60' } } }),
      ],
      [
        'R unexpected final URL',
        makePairFetch(validR, validO, {
          rOpts: { url: 'https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev/index.html' },
        }),
      ],
    ];

    for (const [label, fetchImpl] of badCases) {
      let calledSla = false;
      const wrappedFetch = async (url, init) => {
        if (url.includes('/api/export/sla')) calledSla = true;
        return fetchImpl(url, init);
      };
      const res = await main([], {
        fetchImpl: wrappedFetch,
        now: () => FIXED_NOW_MS,
        sleepImpl: async () => {},
      });
      assert.equal(res.exitCode, 1, `expected exitCode 1 for ${label}`);
      assert.equal(res.stdout, '', `expected 0 bytes stdout for ${label}`);
      assert.match(res.stderr, /^HOLD /, `expected HOLD stderr for ${label}`);
      assert.equal(calledSla, false, `must never fall back to SLA on ${label}`);
    }
  });

  it('07: rejects non-observed states, duplicates, exclusions, untimed, unknown, bad sums, 49 rows, future ts, bad/dup hash, bad releaseMs, and markdown injection', async () => {
    const validO = buildOverviewFixture(BASE_16_RUNS);
    const expectHold = (label, R, O = validO) => {
      assert.throws(() => validateAndSummarize(R, O, FIXED_NOW_MS), /HOLD /, `expected HOLD for ${label}`);
    };

    for (const badState of ['missing', 'empty', 'no_eligible', 'partial']) {
      const r = buildReportFixture(BASE_16_RUNS);
      r.history.state = badState;
      expectHold(`state=${badState}`, r);
    }

    const rDup = buildReportFixture(BASE_16_RUNS);
    rDup.history.duplicateRows = 1;
    expectHold('duplicateRows=1', rDup);

    const rExcl = buildReportFixture(BASE_16_RUNS);
    rExcl.history.excludedRows = 1;
    expectHold('excludedRows=1', rExcl);

    const rUntimed = buildReportFixture(BASE_16_RUNS);
    rUntimed.runs[6].releaseMs = null;
    expectHold('untimed decrypted row', rUntimed);

    const rUnknown = buildReportFixture(BASE_16_RUNS);
    rUnknown.runs[6].outcome = 'unknown';
    expectHold('unknown outcome', rUnknown);

    const rSumMismatch = buildReportFixture(BASE_16_RUNS);
    rSumMismatch.postRecovery.decrypted = 9;
    expectHold('cohort sum mismatch', rSumMismatch);

    // 49 rows (> capacity 48)
    const runs49 = Array.from({ length: 49 }, (_, i) => ({
      startedAt: new Date(Date.parse('2026-12-15T00:00:00.000Z') + i * 3600_000).toISOString(),
      eon: 16,
      txHash: makeHexHash(100 + i),
      outcome: 'decrypted',
      apiMatched: true,
      releaseMs: 6000 + i,
    }));
    expectHold('49 rows', buildReportFixture(runs49), buildOverviewFixture(runs49));

    // Future generatedAt (> 5s ahead)
    expectHold(
      'future generatedAt',
      buildReportFixture(BASE_16_RUNS, { generatedAt: '2026-12-17T07:57:20.000Z' }),
    );

    // Malformed txHash
    const rBadHash = buildReportFixture(BASE_16_RUNS);
    rBadHash.runs[0].txHash = '0x1234';
    expectHold('malformed hash', rBadHash);

    // Case-insensitive duplicate txHash
    const rCaseDup = buildReportFixture(BASE_16_RUNS);
    rCaseDup.runs[1].txHash = rCaseDup.runs[0].txHash.toUpperCase().replace(/^0X/, '0x');
    expectHold('case-insensitive duplicate hash', rCaseDup);

    // Negative, string, non-integer releaseMs
    for (const [tag, badVal] of [
      ['negative', -1],
      ['string', '6287'],
      ['float', 6287.5],
    ]) {
      const rBadMs = buildReportFixture(BASE_16_RUNS);
      rBadMs.runs[6].releaseMs = badVal;
      expectHold(`releaseMs ${tag}`, rBadMs);
    }

    // Markdown injection attempts — ensure HOLD and stderr never echoes injected payload
    const injectionPayload = '[evil](https://evil.example)';
    const rInjHash = buildReportFixture(BASE_16_RUNS);
    rInjHash.runs[0].txHash = injectionPayload;
    const resInj = await main([], {
      fetchImpl: makePairFetch(rInjHash, validO),
      now: () => FIXED_NOW_MS,
      sleepImpl: async () => {},
    });
    assert.equal(resInj.exitCode, 1);
    assert.equal(resInj.stdout, '');
    assert.doesNotMatch(resInj.stderr, /evil\.example/);

    const rInjOutcome = buildReportFixture(BASE_16_RUNS);
    rInjOutcome.runs[0].outcome = injectionPayload;
    expectHold('markdown injection in outcome', rInjOutcome);
  });

  it('08: Overview cumulative guards (P=0, H>P, B+I>P, missing C, date/pct mismatch HOLD; 814+21>834 and B+I<P PASS)', () => {
    const R = buildReportFixture(BASE_16_RUNS);

    // Valid: H + F = 814 + 21 = 835 > 834 = P, and B + I = 819 + 15 = 834 <= P, plus B + I < P (810 + 10 < 834)
    const okOverlap = validateAndSummarize(
      R,
      buildOverviewFixture(BASE_16_RUNS, {
        total_pulse_samples: 834,
        chiado_healthy_samples: 814,
        chiado_5xx_samples: 21,
        b2_confirmed_count: 810,
        b2_inconclusive_count: 10,
      }),
      FIXED_NOW_MS,
    );
    assert.equal(okOverlap.cumulative.chiadoHealthySamples + okOverlap.cumulative.chiado5xxSamples, 835);
    assert.equal(okOverlap.cumulative.b2ConfirmedCount + okOverlap.cumulative.b2InconclusiveCount, 820);

    const invalidOverviews = [
      ['P=0', buildOverviewFixture(BASE_16_RUNS, { total_pulse_samples: 0, chiado_healthy_samples: 0, chiado_5xx_samples: 0, b2_confirmed_count: 0, b2_inconclusive_count: 0, chiado_uptime_pct: 0 })],
      ['H>P', buildOverviewFixture(BASE_16_RUNS, { total_pulse_samples: 834, chiado_healthy_samples: 835, chiado_uptime_pct: 100.12 })],
      ['B+I>P', buildOverviewFixture(BASE_16_RUNS, { total_pulse_samples: 834, b2_confirmed_count: 820, b2_inconclusive_count: 15 })],
      ['missing C', buildOverviewFixture(BASE_16_RUNS, { sla_cumulative: null })],
      ['to_date mismatch with pulse date', buildOverviewFixture(BASE_16_RUNS, { to_date: '2026-12-16' })],
      ['wrong chiado_uptime_pct', buildOverviewFixture(BASE_16_RUNS, { chiado_uptime_pct: 97.61 })],
    ];

    for (const [label, badO] of invalidOverviews) {
      assert.throws(() => validateAndSummarize(R, badO, FIXED_NOW_MS), /HOLD /, `expected HOLD for ${label}`);
    }
  });

  it('09: 90s/91s drift, 45m/45m+1s pulse age, and max-1 full-pair retry on latest tx mismatch', async () => {
    const validR = buildReportFixture(BASE_16_RUNS, { generatedAt: '2026-12-17T07:57:06.000Z' });

    // 90s drift PASS
    const o90s = buildOverviewFixture(BASE_16_RUNS, { generated_at: '2026-12-17T07:55:36.000Z' });
    assert.ok(validateAndSummarize(validR, o90s, FIXED_NOW_MS));

    // 91s drift HOLD
    const o91s = buildOverviewFixture(BASE_16_RUNS, { generated_at: '2026-12-17T07:55:35.000Z' });
    assert.throws(() => validateAndSummarize(validR, o91s, FIXED_NOW_MS), /HOLD clock_drift/);

    // 45m pulse PASS vs 45m+1s HOLD
    const oPulse45m = buildOverviewFixture(BASE_16_RUNS, {
      pulseTimestamp: new Date(FIXED_NOW_MS - 45 * 60_000).toISOString(),
    });
    assert.ok(validateAndSummarize(validR, oPulse45m, FIXED_NOW_MS));

    const oPulse45m1s = buildOverviewFixture(BASE_16_RUNS, {
      pulseTimestamp: new Date(FIXED_NOW_MS - (45 * 60_000 + 1000)).toISOString(),
    });
    assert.throws(() => validateAndSummarize(validR, oPulse45m1s, FIXED_NOW_MS), /HOLD stale_pulse/);

    // Latest tx mismatch recovers on single retry (replacing BOTH R and O)
    const staleO = buildOverviewFixture(BASE_16_RUNS.slice(0, -1));
    const freshO = buildOverviewFixture(BASE_16_RUNS);
    let rCalls = 0;
    let oCalls = 0;
    const sleepCalls = [];
    const recoveringFetch = async (url) => {
      if (url === R2_EVIDENCE_URL) {
        rCalls++;
        return makeJsonResponse(validR, {
          status: 200,
          url: R2_EVIDENCE_URL,
          headers: { 'cache-control': 'no-store' },
        });
      }
      oCalls++;
      return makeJsonResponse(oCalls === 1 ? staleO : freshO, {
        status: 200,
        url: OVERVIEW_URL,
      });
    };

    const resOk = await main([], {
      fetchImpl: recoveringFetch,
      now: () => FIXED_NOW_MS,
      sleepImpl: async (ms) => sleepCalls.push(ms),
    });
    assert.equal(resOk.exitCode, 0);
    assert.equal(rCalls, 2, 'retry must re-fetch R as well');
    assert.equal(oCalls, 2, 'retry must re-fetch O as well');
    assert.deepEqual(sleepCalls, [35_000]);

    // Persistent mismatch stops after 1 retry with 0 bytes stdout
    let pRCalls = 0;
    let pOCalls = 0;
    const pSleeps = [];
    const persistentMismatchFetch = async (url) => {
      if (url === R2_EVIDENCE_URL) {
        pRCalls++;
        return makeJsonResponse(validR, {
          status: 200,
          url: R2_EVIDENCE_URL,
          headers: { 'cache-control': 'no-store' },
        });
      }
      pOCalls++;
      return makeJsonResponse(staleO, { status: 200, url: OVERVIEW_URL });
    };
    const resFail = await main([], {
      fetchImpl: persistentMismatchFetch,
      now: () => FIXED_NOW_MS,
      sleepImpl: async (ms) => pSleeps.push(ms),
    });
    assert.equal(resFail.exitCode, 1);
    assert.equal(resFail.stdout, '');
    assert.match(resFail.stderr, /^HOLD latest_run_mismatch/);
    assert.equal(pRCalls, 2);
    assert.equal(pOCalls, 2);
    assert.deepEqual(pSleeps, [35_000]);
  });

  it('10: 48-row atCapacity with 51 cumulative runs renders retained-only 48; unexplained gap or R>C HOLDs', () => {
    // 48 post-recovery retained rows (the 6 Dec 8-11 outage stalls rotated out of ring buffer)
    const runs48 = Array.from({ length: 48 }, (_, i) => ({
      startedAt: new Date(Date.parse('2026-12-15T07:00:00.000Z') + i * 3600_000).toISOString(),
      eon: 16,
      txHash: makeHexHash(200 + i),
      outcome: 'decrypted',
      apiMatched: true,
      releaseMs: 6000 + i * 10,
    }));
    const R48 = buildReportFixture(runs48);
    const O51 = buildOverviewFixture(runs48, {
      from_date: '2026-12-15',
      to_date: '2026-12-17',
      days_tracked: 3,
      total_canary_runs: 51,
      canary_decrypted_runs: 48,
      canary_stalled_runs: 3,
    });

    const sum48 = validateAndSummarize(R48, O51, FIXED_NOW_MS);
    assert.equal(sum48.retainedOnly, true);
    const md48 = renderMarkdown(sum48);
    assert.match(md48, /48\/48 retained runs decrypted \(retained only; 51 cumulative runs/);
    assert.doesNotMatch(md48, /51\/51/);
    assert.doesNotMatch(md48, /During the outage window/);

    // R in-window (48) > C (45) -> HOLD
    const O45 = buildOverviewFixture(runs48, {
      from_date: '2026-12-15',
      to_date: '2026-12-17',
      days_tracked: 3,
      total_canary_runs: 45,
      canary_decrypted_runs: 45,
      canary_stalled_runs: 0,
    });
    assert.throws(() => validateAndSummarize(R48, O45, FIXED_NOW_MS), /HOLD rollup_count_mismatch/);

    // Unexplained gap when NOT at capacity (16 retained rows vs C=19) -> HOLD
    const R16 = buildReportFixture(BASE_16_RUNS);
    const O19 = buildOverviewFixture(BASE_16_RUNS, { total_canary_runs: 19 });
    assert.throws(() => validateAndSummarize(R16, O19, FIXED_NOW_MS), /HOLD rollup_count_mismatch/);
  });

  it('11: exactly 2 GETs with strict options/0 credentials, byte-identical output, B2 read only from O, 0 file writes on error', async () => {
    const R = buildReportFixture(BASE_16_RUNS);
    // Inject spoofed B2 fields on R to verify script ignores them and reads B2 strictly from O
    R.b2_confirmed_count = 99999;
    R.b2_inconclusive_count = 99999;
    const O = buildOverviewFixture(BASE_16_RUNS);

    const calls = [];
    const res1 = await main([], {
      fetchImpl: makePairFetch(R, O, { calls }),
      now: () => FIXED_NOW_MS,
      sleepImpl: async () => {},
    });
    const res2 = await main([], {
      fetchImpl: makePairFetch(R, O),
      now: () => FIXED_NOW_MS,
      sleepImpl: async () => {},
    });

    assert.equal(res1.exitCode, 0);
    assert.equal(calls.length, 2);
    assert.deepEqual(
      calls.map((c) => c.url).sort(),
      [OVERVIEW_URL, R2_EVIDENCE_URL].sort(),
    );
    for (const c of calls) {
      assert.equal(c.init.method, 'GET');
      assert.equal(c.init.redirect, 'error');
      assert.equal(c.init.cache, 'no-store');
      assert.equal(c.init.credentials, 'omit');
      assert.equal(c.init.headers.Accept, 'application/json');
      assert.equal(c.init.headers.Authorization, undefined);
      assert.equal(c.init.headers.Cookie, undefined);
    }
    assert.equal(res1.stdout, res2.stdout, 'identical fixture must produce byte-identical output');
    assert.match(res1.stdout, /819 multi-JSON 400 responses and 15 inconclusive results/);
    assert.doesNotMatch(res1.stdout, /99999/);

    // Network failure leaves draft file completely untouched
    const beforeStat = await stat(DEFAULT_DRAFT_PATH);
    const beforeBytes = await readFile(DEFAULT_DRAFT_PATH, 'utf8');
    const errRes = await main([], {
      fetchImpl: async () => {
        throw new Error('ECONNRESET');
      },
      now: () => FIXED_NOW_MS,
      sleepImpl: async () => {},
    });
    const afterStat = await stat(DEFAULT_DRAFT_PATH);
    const afterBytes = await readFile(DEFAULT_DRAFT_PATH, 'utf8');
    assert.equal(errRes.exitCode, 1);
    assert.equal(errRes.stdout, '');
    assert.equal(afterBytes, beforeBytes);
    assert.equal(afterStat.mtimeMs, beforeStat.mtimeMs);
  });

  it('12: validates complete draft (10 headings, 3-5 sentences, <=600 words, addresses, award sum, 0 placeholders/Day 9, --check parity)', async () => {
    const R = buildReportFixture(BASE_16_RUNS);
    const O = buildOverviewFixture(BASE_16_RUNS);
    const summary = validateAndSummarize(R, O, FIXED_NOW_MS);
    const renderedBlock = renderMarkdown(summary);

    const template = await readFile(DEFAULT_DRAFT_PATH, 'utf8');
    // Unsubstituted template MUST fail --check (placeholders still present)
    assert.throws(() => validateDraftDocument(template, summary, FIXED_NOW_MS), /HOLD draft_placeholder/);

    const completedDraft = template
      .replace('{{R2_SNAPSHOT}}', renderedBlock)
      .replace(
        '{{PUBLIC_CODE_PERMALINK}}',
        'https://github.com/janitestkr-collab/shutterpulse/tree/6d7df00af5464f432f269405014993b1df2179cc',
      )
      .replace(
        '{{PUBLIC_AUDIT_PERMALINK}}',
        'https://github.com/janitestkr-collab/shutterpulse/blob/6d7df00af5464f432f269405014993b1df2179cc/README.md#why-shutterpulse-exists-empirical-blockers-b1b5',
      )
      .replace(
        '{{VERIFIED_CONTACT_URL}}',
        'https://github.com/janitestkr-collab/shutterpulse/issues',
      );

    const validated = validateDraftDocument(completedDraft, summary, FIXED_NOW_MS);
    assert.equal(validated.requestedAmount, 1600);
    assert.ok(validated.wordCount <= 600, `wordCount ${validated.wordCount} exceeded 600`);
    assert.ok(validated.wordCount <= 550, `wordCount ${validated.wordCount} exceeded conservative 550 target`);
    assert.equal(countSeedGovWords(completedDraft), validated.wordCount);

    // --check passes when fresh R/O have newer generatedAt (within 5m) and identical observations
    const laterR = buildReportFixture(BASE_16_RUNS, { generatedAt: '2026-12-17T08:00:00.000Z' });
    const laterO = buildOverviewFixture(BASE_16_RUNS, { generated_at: '2026-12-17T08:00:01.000Z' });
    const checkOk = await main(['--check'], {
      fetchImpl: makePairFetch(laterR, laterO),
      now: () => Date.parse('2026-12-17T08:00:02.000Z'),
      sleepImpl: async () => {},
      readFileImpl: async () => completedDraft,
    });
    assert.equal(checkOk.exitCode, 0);
    assert.equal(checkOk.stdout, '');
    assert.equal(checkOk.stderr, '');

    // Reject stale block (> 5 minutes old)
    const staleNowMs = Date.parse('2026-12-17T08:02:10.000Z');
    const staleR = buildReportFixture(BASE_16_RUNS, { generatedAt: '2026-12-17T08:02:09.000Z' });
    const staleO = buildOverviewFixture(BASE_16_RUNS, { generated_at: '2026-12-17T08:02:09.000Z' });
    const staleSum = validateAndSummarize(staleR, staleO, staleNowMs);
    assert.throws(() => validateDraftDocument(completedDraft, staleSum, staleNowMs), /HOLD draft_block_stale/);

    // Reject mutated observation count inside block
    const tamperedDraft = completedDraft.replace('814/834 (97.60%)', '815/835 (97.60%)');
    assert.throws(() => validateDraftDocument(tamperedDraft, summary, FIXED_NOW_MS), /HOLD draft_mismatch/);

    // Reject stale Day 9 wording outside markers
    const day9Draft = completedDraft.replace('On December 11,', 'On Day 9, December 11,');
    assert.throws(() => validateDraftDocument(day9Draft, summary, FIXED_NOW_MS), /HOLD draft_stale_text/);

    // Reject mismatched payment address
    const badAddrDraft = completedDraft.replace(
      EXPECTED_PAYMENT_ADDRESS,
      '0x000000000000000000000000000000000000dead',
    );
    assert.throws(() => validateDraftDocument(badAddrDraft, summary, FIXED_NOW_MS), /HOLD draft_address/);

    // Reject award rationale sum mismatch
    const badAwardDraft = completedDraft.replace('USD 650 covers', 'USD 700 covers');
    assert.throws(() => validateDraftDocument(badAwardDraft, summary, FIXED_NOW_MS), /HOLD draft_award/);

    // P1-1: Reject address with extra trailing or leading alphanumeric characters
    const suffixAddrDraft = completedDraft.replace(
      EXPECTED_PAYMENT_ADDRESS,
      `${EXPECTED_PAYMENT_ADDRESS}a`,
    );
    assert.throws(() => validateDraftDocument(suffixAddrDraft, summary, FIXED_NOW_MS), /HOLD draft_address/);
    const prefixAddrDraft = completedDraft.replace(
      EXPECTED_PAYMENT_ADDRESS,
      `z${EXPECTED_PAYMENT_ADDRESS}`,
    );
    assert.throws(() => validateDraftDocument(prefixAddrDraft, summary, FIXED_NOW_MS), /HOLD draft_address/);

    // P1-2: Reject stale variable probe stats outside markers (including generator's own sentence format via 2-snapshot check)
    const staleProbesDraft = completedDraft.replace(
      'Proceed with a Chiado integration trial.',
      'Proceed with a Chiado integration trial. 737 probes with 717 healthy encryption-data checks (97.29% uptime).',
    );
    assert.throws(() => validateDraftDocument(staleProbesDraft, summary, FIXED_NOW_MS), /HOLD draft_stale_text/);

    const olderOverview = buildOverviewFixture(BASE_16_RUNS, {
      total_pulse_samples: 737,
      chiado_healthy_samples: 717,
      chiado_uptime_pct: 97.29,
      b2_confirmed_count: 722,
      b2_inconclusive_count: 15,
    });
    const olderSummary = validateAndSummarize(buildReportFixture(BASE_16_RUNS), olderOverview, FIXED_NOW_MS);
    const olderRendered = renderMarkdown(olderSummary);
    const olderEncSentence = olderRendered.match(/Encryption-data checks passed \d+\/\d+ \([^)]+\)\./)?.[0];
    assert.equal(olderEncSentence, 'Encryption-data checks passed 717/737 (97.29%).');
    const leakedGenDraft = completedDraft.replace(
      'Proceed with a Chiado integration trial.',
      `${olderEncSentence} Proceed with a Chiado integration trial.`,
    );
    const leakedCheck = await main(['--check'], {
      fetchImpl: makePairFetch(laterR, laterO),
      now: () => Date.parse('2026-12-17T08:00:02.000Z'),
      sleepImpl: async () => {},
      readFileImpl: async () => leakedGenDraft,
    });
    assert.equal(leakedCheck.exitCode, 1);
    assert.equal(leakedCheck.stdout, '');
    assert.equal(leakedCheck.stderr.trim(), 'HOLD draft_stale_text outside_markers');

    // Every single generated telemetry paragraph from the older snapshot must be rejected if pasted outside markers
    for (const para of olderRendered.split('\n\n').slice(0, 4)) {
      const pasted = completedDraft.replace('Proceed with a Chiado integration trial.', `${para} Proceed with a Chiado integration trial.`);
      assert.throws(() => validateDraftDocument(pasted, summary, FIXED_NOW_MS), /HOLD draft_stale_text/);
    }

    // P1-2: Reject duplicate heading appended at end
    const dupHeadingDraft = `${completedDraft}\n\n### 10. Contact and payment details\nExtra.\n`;
    assert.throws(() => validateDraftDocument(dupHeadingDraft, summary, FIXED_NOW_MS), /HOLD draft_headings/);

    // P1-2: Reject extra non-official heading
    const extraHeadingDraft = `${completedDraft}\n\n### 11. Bonus\nExtra.\n`;
    assert.throws(() => validateDraftDocument(extraHeadingDraft, summary, FIXED_NOW_MS), /HOLD draft_headings/);
  });

  it('13 · real Worker producer outageWindow format (Z vs .000Z), ±1ms bounds, empty final URL, and sanitized history.state', async () => {
    const { buildR2EvidenceReport } = await import('../apps/worker/dist/r2-evidence.js');
    const rawCanaries = BASE_16_RUNS.map((r, idx) => ({
      run_id: `real-prod-run-${idx}`,
      timestamp: r.startedAt,
      network: 'chiado',
      eon: r.eon,
      pass: r.outcome === 'decrypted',
      failed_stage: r.outcome === 'decrypted' ? null : r.outcome,
      tx_hash: r.txHash,
      identity: `0x${String(idx + 1).padStart(64, '0')}`,
      decryption_timestamp: Math.floor(Date.parse(r.startedAt) / 1000) + 60,
      key_release_delay_ms: r.releaseMs,
      plaintext_match: r.outcome === 'decrypted',
      api_decrypt_commitment_match: r.apiMatched,
    }));
    const realReport = buildR2EvidenceReport(rawCanaries, FIXED_NOW_MS);
    assert.equal(realReport.outageWindow.startInclusive, '2026-12-07T00:00:00Z');
    assert.equal(realReport.outageWindow.endInclusive, '2026-12-11T23:00:00Z');

    const overview = buildOverviewFixture(BASE_16_RUNS);
    const resReal = await main([], {
      fetchImpl: makePairFetch(realReport, overview),
      now: () => FIXED_NOW_MS,
      sleepImpl: async () => {},
    });
    assert.equal(resReal.exitCode, 0);
    assert.ok(resReal.stdout.length > 0);
    assert.equal(resReal.stderr, '');

    // Both .000Z and ±1ms boundary checks
    const msReport = buildReportFixture(BASE_16_RUNS, {
      outageWindow: {
        startInclusive: '2026-12-07T00:00:00.000Z',
        endInclusive: '2026-12-11T23:00:00.000Z',
      },
    });
    assert.doesNotThrow(() => validateAndSummarize(msReport, overview, FIXED_NOW_MS));

    for (const [s, e] of [
      ['2026-12-06T23:59:59.999Z', '2026-12-11T23:00:00Z'],
      ['2026-12-07T00:00:00.001Z', '2026-12-11T23:00:00Z'],
      ['2026-12-07T00:00:00Z', '2026-12-11T22:59:59.999Z'],
      ['2026-12-07T00:00:00Z', '2026-12-11T23:00:00.001Z'],
    ]) {
      const badWin = buildReportFixture(BASE_16_RUNS, {
        outageWindow: { startInclusive: s, endInclusive: e },
      });
      assert.throws(() => validateAndSummarize(badWin, overview, FIXED_NOW_MS), /HOLD schema R\.outageWindow/);
    }

    // P2-1: Empty final URL on R2 response is rejected
    const emptyUrlRes = await main([], {
      fetchImpl: async (reqUrl) => {
        if (reqUrl === R2_EVIDENCE_URL) {
          return {
            status: 200,
            url: '',
            headers: new Headers({
              'content-type': 'application/json; charset=utf-8',
              'cache-control': 'no-store',
            }),
            text: async () => JSON.stringify(realReport),
          };
        }
        return {
          status: 200,
          url: OVERVIEW_URL,
          headers: new Headers({ 'content-type': 'application/json' }),
          text: async () => JSON.stringify(overview),
        };
      },
      now: () => FIXED_NOW_MS,
      sleepImpl: async () => {},
    });
    assert.equal(emptyUrlRes.exitCode, 1);
    assert.equal(emptyUrlRes.stdout, '');
    assert.equal(emptyUrlRes.stderr.trim(), 'HOLD final_url r2-evidence.json');

    // P2-2: Raw multiline history.state must never leak into stderr
    const badStateReport = buildReportFixture(BASE_16_RUNS);
    badStateReport.history.state = 'partial\nINJECTED_SECOND_LINE_SECRET';
    const badStateRes = await main([], {
      fetchImpl: makePairFetch(badStateReport, overview),
      now: () => FIXED_NOW_MS,
      sleepImpl: async () => {},
    });
    assert.equal(badStateRes.exitCode, 1);
    assert.equal(badStateRes.stdout, '');
    assert.equal(badStateRes.stderr.trim(), 'HOLD history_state R.history.state');
    assert.equal(badStateRes.stderr.includes('INJECTED_SECOND_LINE_SECRET'), false);
  });
});
