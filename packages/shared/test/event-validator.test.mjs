import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateEventTrigger,
  parseEventSignature,
  parseShutterApiError,
  sanitizeErrorText,
  csvSafeCell,
  SHUTTER_REVEAL_DELAY_THRESHOLD_MS,
  SHUTTER_MAINNET_REVEAL_BENCHMARK,
  CHIADO_BOOTNODE_OUTAGE_WINDOW,
  classifyRevealDelay,
  isWithinChiadoBootnodeOutageWindow,
  isChiadoBootnodeOutageStall,
  computeCanaryRecoveryStats,
} from '../dist/index.js';

const VALID_CONTRACT = '0x3465a347342B72BCf800aBf814324ba4a803c32b';
const VALID_FROM = '0x456d9347342B72BCf800bBf117391ac2f807c6bF';

test('validateEventTrigger accepts canonical Shutter Transfer event trigger', () => {
  const result = validateEventTrigger({
    contract: VALID_CONTRACT,
    eventSig: 'event Transfer(address indexed from, address indexed to, uint256 amount)',
    arguments: [
      { name: 'from', op: 'eq', bytes: VALID_FROM },
      { name: 'amount', op: 'gte', number: '25433' },
    ],
  });
  assert.equal(result.valid, true);
  assert.equal(result.autoFixed, false);
  assert.equal(result.fixedValid, true);
  assert.equal(result.issues.filter((i) => i.severity === 'error').length, 0);
  assert.equal(result.parsedSignature?.canonicalTopic0Signature, 'Transfer(address,address,uint256)');
  assert.equal(result.parsedSignature?.params[0]?.offset, 1);
  assert.equal(result.parsedSignature?.params[1]?.offset, 2);
  assert.equal(result.parsedSignature?.params[2]?.offset, 4);
});

test('validateEventTrigger catches & auto-fixes shutter-api README bug B3 (param order + literal int)', () => {
  const result = validateEventTrigger({
    contract: VALID_CONTRACT,
    eventSig: 'event Transfer(indexed from address, indexed to address, uint256 amount)',
    arguments: [
      { name: 'from', op: 'eq', bytes: VALID_FROM },
      { name: 'amount', op: 'gte', number: 25433 },
    ],
  });
  assert.equal(result.valid, false);
  assert.equal(result.autoFixed, true);
  assert.equal(result.fixedValid, true);

  const codes = result.issues.map((i) => i.code);
  assert.ok(codes.includes('INVALID_SOL_PARAM_ORDER'));
  assert.ok(codes.includes('NUMBER_LITERAL_NOT_STRING'));

  assert.equal(
    result.fixedPayload?.eventSig,
    'event Transfer(address indexed from, address indexed to, uint256 amount)',
  );
  assert.equal(result.fixedPayload?.arguments[1]?.number, '25433');
  assert.equal(typeof result.fixedPayload?.arguments[1]?.number, 'string');

  // Re-validating fixedPayload must pass cleanly!
  const recheck = validateEventTrigger(result.fixedPayload);
  assert.equal(recheck.valid, true);
});

test('validateEventTrigger catches indexed param using non-eq op and number instead of bytes', () => {
  const result = validateEventTrigger({
    contract: VALID_CONTRACT,
    eventSig: 'event Bid(uint256 indexed auctionId, uint256 amount)',
    arguments: [
      { name: 'auctionId', op: 'gte', number: '42' },
      { name: 'amount', op: 'gt', number: '1000' },
    ],
  });
  assert.equal(result.valid, false);
  assert.equal(result.autoFixed, true);
  assert.equal(result.fixedValid, true);

  const codes = result.issues.map((i) => i.code);
  assert.ok(codes.includes('INDEXED_INVALID_OP'));
  assert.ok(codes.includes('INDEXED_USES_NUMBER'));
  assert.deepEqual(result.fixedPayload?.arguments[0], {
    name: 'auctionId',
    op: 'eq',
    bytes: '0x2a',
  });
});

test('validateEventTrigger proactively flags unsupported arrays and structs/tuples', () => {
  const arrayRes = validateEventTrigger({
    contract: VALID_CONTRACT,
    eventSig: 'event BatchTransfer(address indexed from, uint256[] amounts)',
    arguments: [{ name: 'from', op: 'eq', bytes: VALID_FROM }],
  });
  assert.equal(arrayRes.valid, false);
  assert.equal(arrayRes.fixedValid, false);
  assert.ok(arrayRes.issues.some((i) => i.code === 'UNSUPPORTED_ARRAY_TYPE'));

  const tupleRes = validateEventTrigger({
    contract: VALID_CONTRACT,
    eventSig: 'event OrderFilled((address maker, uint256 price) order, uint256 filled)',
    arguments: [{ name: 'filled', op: 'gte', number: '10' }],
  });
  assert.equal(tupleRes.valid, false);
  assert.ok(tupleRes.issues.some((i) => i.code === 'UNSUPPORTED_STRUCT_OR_TUPLE'));

  const structRes = validateEventTrigger({
    contract: VALID_CONTRACT,
    eventSig: 'event SwapExecuted(SwapParams params, uint256 outAmount)',
    arguments: [],
  });
  assert.equal(structRes.valid, false);
  assert.ok(structRes.issues.some((i) => i.code === 'UNSUPPORTED_STRUCT_OR_TUPLE'));
});

test('validateEventTrigger catches duplicate/unknown arg names and invalid/zero contract address', () => {
  const zeroRes = validateEventTrigger({
    contract: '0x0000000000000000000000000000000000000000',
    eventSig: 'event Transfer(address indexed from, uint256 amount)',
    arguments: [
      { name: 'unknownArg', op: 'eq', bytes: VALID_FROM },
      { name: 'amount', op: 'eq', number: '1' },
      { name: 'amount', op: 'gte', number: '2' },
    ],
  });
  assert.equal(zeroRes.valid, false);
  const codes = zeroRes.issues.map((i) => i.code);
  assert.ok(codes.includes('CONTRACT_ZERO_ADDRESS'));
  assert.ok(codes.includes('UNKNOWN_ARGUMENT_NAME'));
  assert.ok(codes.includes('DUPLICATE_ARGUMENT_NAME'));

  const badContract = validateEventTrigger({
    contract: '0x1234',
    eventSig: 'event Ping(uint256 nonce)',
    arguments: [],
  });
  assert.ok(badContract.issues.some((i) => i.code === 'INVALID_CONTRACT_ADDRESS'));
});

test('validateEventTrigger catches non-uint256 numeric inequality gotcha (e.g. uint64)', () => {
  const res = validateEventTrigger({
    contract: VALID_CONTRACT,
    eventSig: 'event Tick(uint64 epoch, address indexed sender)',
    arguments: [{ name: 'epoch', op: 'gte', number: '10' }],
  });
  assert.equal(res.valid, false);
  assert.ok(res.issues.some((i) => i.code === 'NON_UINT256_INVALID_OP'));
  assert.ok(res.issues.some((i) => i.code === 'NON_UINT256_USES_NUMBER'));
});

test('parseEventSignature enforces EVM max 3 indexed topics and auto-fixes trailing indexed', () => {
  const tooMany = parseEventSignature(
    'event FourTopics(address indexed a, address indexed b, address indexed c, uint256 indexed d)',
  );
  assert.ok(tooMany.issues.some((i) => i.code === 'TOO_MANY_INDEXED_PARAMS'));

  const trailingIndexed = parseEventSignature('event Transfer(address from indexed, uint256 amount)');
  assert.equal(
    trailingIndexed.parsed.fixedEventSig,
    'event Transfer(address indexed from, uint256 amount)',
  );
});

test('parseShutterApiError safely parses shutter-api corrupted multi-JSON 400 body without crashing', () => {
  const corruptedBody =
    '[{"error":"description: unable to decode request body, JSON invalid,  metadata: json: cannot unmarshal number into Go struct field EventArgument.arguments.number of type string"}]' +
    '{"description":"unable to parse event trigger definition","metadata":"Contract address empty","statusCode":400}' +
    '{"description":"event trigger definition invalid","metadata":"dial tcp 10.42.0.19:3000: connect: connection refused","statusCode":400}';

  // Confirm raw JSON.parse would crash on this payload!
  assert.throws(() => JSON.parse(corruptedBody));

  const parsed = parseShutterApiError(corruptedBody, 400);
  assert.equal(parsed.status_code, 400);
  assert.equal(parsed.is_malformed_multi_json, true);
  assert.equal(parsed.chunk_count, 3);
  assert.equal(parsed.messages.length, 3);
  assert.ok(parsed.messages[0].includes('cannot unmarshal number'));
  // Ensure internal IP in metadata was sanitized!
  assert.ok(!parsed.messages.join(' ').includes('10.42.0.19'));
  assert.ok(parsed.messages[2].includes('[redacted-endpoint]'));
});

test('parseShutterApiError handles clean single JSON and HTML 502 error pages gracefully', () => {
  const single = parseShutterApiError('{"description":"decryption key doesnt exist","statusCode":404}', 404);
  assert.equal(single.is_malformed_multi_json, false);
  assert.equal(single.chunk_count, 1);
  assert.equal(single.messages[0], 'decryption key doesnt exist');

  const html502 = parseShutterApiError(
    '<html><head><title>502 Bad Gateway</title></head><body><h1>502 Bad Gateway</h1></body></html>',
    502,
  );
  assert.equal(html502.is_malformed_multi_json, false);
  assert.equal(html502.chunk_count, 0);
  assert.equal(html502.messages[0], 'Upstream HTML error page: 502 Bad Gateway');
});

test('sanitizeErrorText strips all private IPs, dial tcp hosts, and raw IPv4:port leaks', () => {
  const leaked =
    'Post "http://172.18.0.14:3000/v1": dial tcp 10.244.3.18:3000: connect: connection refused; peer 192.168.1.50:8545 & 127.0.0.1:9000';
  const clean = sanitizeErrorText(leaked);
  assert.ok(clean);
  assert.ok(!clean.includes('172.18.0.14'));
  assert.ok(!clean.includes('10.244.3.18'));
  assert.ok(!clean.includes('192.168.1.50'));
  assert.ok(!clean.includes('127.0.0.1'));
  assert.ok(clean.includes('[redacted-endpoint]'));
  assert.ok(clean.includes('[redacted-private-ip]'));
});

test('csvSafeCell neutralizes CSV formula injection, strips private IPs, and enforces RFC 4180 quoting', () => {
  assert.equal(csvSafeCell('=CMD|"/C calc"!A0'), `"'=CMD|""/C calc""!A0"`);
  assert.equal(csvSafeCell('+1+1'), `'+1+1`);
  assert.equal(csvSafeCell('-2+3'), `'-2+3`);
  assert.equal(csvSafeCell('@SUM(1,1)'), `"'@SUM(1,1)"`);
  assert.equal(csvSafeCell('  =HYPERLINK("http://evil")'), `"'  =HYPERLINK(""http://evil"")"`);
  assert.equal(csvSafeCell('\t=1+1'), `'\t=1+1`);
  // Private IP redaction inside CSV cells
  const ipCell = csvSafeCell('dial tcp 10.42.9.17:3000 -> 192.168.1.50');
  assert.ok(!ipCell.includes('10.42.9.17'));
  assert.ok(!ipCell.includes('192.168.1.50'));
  assert.ok(ipCell.includes('[redacted-endpoint]'));
  assert.ok(ipCell.includes('[redacted-private-ip]'));
  // Normal numbers, booleans, dates, and nulls stay clean
  assert.equal(csvSafeCell(42.5), '42.5');
  assert.equal(csvSafeCell(true), 'true');
  assert.equal(csvSafeCell(null), '');
  assert.equal(csvSafeCell('2026-12-09'), '2026-12-09');
  // Commas & newlines properly handled per RFC 4180
  assert.equal(csvSafeCell('line1\r\nline2, "quoted"'), '"line1 line2, ""quoted"""');
});

test('classifyRevealDelay enforces 30,000 ms Shutter core threshold and normal 4-15s window', () => {
  assert.equal(SHUTTER_REVEAL_DELAY_THRESHOLD_MS, 30_000);
  assert.equal(SHUTTER_MAINNET_REVEAL_BENCHMARK.medianMs, 6_400);
  assert.equal(SHUTTER_MAINNET_REVEAL_BENCHMARK.maxMs, 14_800);

  const unknown = classifyRevealDelay(null);
  assert.equal(unknown.state, 'unknown');
  assert.equal(unknown.shouldShowDelayNotice, false);

  const preUnlock = classifyRevealDelay(-5_000);
  assert.equal(preUnlock.state, 'pre-unlock');
  assert.equal(preUnlock.exceedsThreshold, false);

  const normalMedian = classifyRevealDelay(6_400);
  assert.equal(normalMedian.state, 'normal');
  assert.equal(normalMedian.tone, 'ok');
  assert.equal(normalMedian.shouldShowDelayNotice, false);

  const normalMax = classifyRevealDelay(15_000, { keyReleased: true });
  assert.equal(normalMax.state, 'normal');
  assert.equal(normalMax.exceedsThreshold, false);

  const elevated = classifyRevealDelay(22_000);
  assert.equal(elevated.state, 'elevated');
  assert.equal(elevated.exceedsThreshold, false);
  assert.equal(elevated.shouldShowDelayNotice, false);

  const justBeforeBoundary = classifyRevealDelay(29_999);
  assert.equal(justBeforeBoundary.state, 'elevated');
  assert.equal(justBeforeBoundary.exceedsThreshold, false);
  assert.equal(justBeforeBoundary.shouldShowDelayNotice, false);

  const exactBoundary = classifyRevealDelay(30_000);
  assert.equal(exactBoundary.state, 'delayed');
  assert.equal(exactBoundary.tone, 'warn');
  assert.equal(exactBoundary.exceedsThreshold, true);
  assert.equal(exactBoundary.shouldShowDelayNotice, true);

  const delayedWaiting = classifyRevealDelay(30_001);
  assert.equal(delayedWaiting.state, 'delayed');
  assert.equal(delayedWaiting.tone, 'warn');
  assert.equal(delayedWaiting.exceedsThreshold, true);
  assert.equal(delayedWaiting.shouldShowDelayNotice, true);

  const delayedReleased = classifyRevealDelay(35_000, { keyReleased: true });
  assert.equal(delayedReleased.state, 'delayed');
  assert.equal(delayedReleased.exceedsThreshold, true);
  assert.ok(delayedReleased.label.includes('30s+'));
});

test('isChiadoBootnodeOutageStall matches exact Dec 7-11 UTC window and preserves failure-stage separation', () => {
  assert.equal(CHIADO_BOOTNODE_OUTAGE_WINDOW.startIso, '2026-12-07T00:00:00Z');
  assert.equal(CHIADO_BOOTNODE_OUTAGE_WINDOW.endIso, '2026-12-11T23:00:00Z');

  // Exact boundary checks
  assert.equal(isWithinChiadoBootnodeOutageWindow('2026-12-06T23:59:59.999Z'), false);
  assert.equal(isWithinChiadoBootnodeOutageWindow('2026-12-07T00:00:00.000Z'), true);
  assert.equal(isWithinChiadoBootnodeOutageWindow('2026-12-11T23:00:00.000Z'), true);
  assert.equal(isWithinChiadoBootnodeOutageWindow('2026-12-11T23:00:00.001Z'), false);
  assert.equal(isWithinChiadoBootnodeOutageWindow('not-a-timestamp'), false);

  // Chiado poll_decryption_key stall inside window -> true
  assert.equal(
    isChiadoBootnodeOutageStall({
      network: 'chiado',
      pass: false,
      failed_stage: 'poll_decryption_key',
      timestamp: '2026-12-09T06:26:51.261Z',
    }),
    true,
  );

  // Preserves failure-stage separation: pre-key and post-key failures are NOT bootnode key-release stalls
  for (const stage of ['get_data', 'encrypt', 'register_identity', 'decrypt', 'verify_plaintext']) {
    assert.equal(
      isChiadoBootnodeOutageStall({
        network: 'chiado',
        pass: false,
        failed_stage: stage,
        timestamp: '2026-12-09T06:26:51.261Z',
      }),
      false,
      `stage ${stage} must not be classified as bootnode poll_decryption_key stall`,
    );
  }

  // Passing run inside window -> false
  assert.equal(
    isChiadoBootnodeOutageStall({
      network: 'chiado',
      pass: true,
      failed_stage: null,
      timestamp: '2026-12-08T14:00:00.000Z',
    }),
    false,
  );

  // Stall after Dec 11 23:00:00Z recovery -> false
  assert.equal(
    isChiadoBootnodeOutageStall({
      network: 'chiado',
      pass: false,
      failed_stage: 'poll_decryption_key',
      timestamp: '2026-12-12T01:00:00.000Z',
    }),
    false,
  );
});

test('computeCanaryRecoveryStats dynamically computes post-recovery consecutive pass rate and cumulative stats', () => {
  const empty = computeCanaryRecoveryStats([]);
  assert.equal(empty.totalRuns, 0);
  assert.equal(empty.cumulativePassRatePct, null);
  assert.equal(empty.postRecoveryPassRatePct, null);
  assert.equal(empty.postRecoveryConsecutivePasses, 0);

  const makeRun = (overrides) => ({
    run_id: `run-${overrides.timestamp}`,
    timestamp: overrides.timestamp,
    network: 'chiado',
    pass: overrides.pass,
    failed_stage: overrides.failed_stage ?? null,
    eon: 16,
    identity: '0x01',
    tx_hash: '0x02',
    lead_sec: 65,
    decryption_timestamp: 1797000000,
    get_data_latency_ms: 400,
    register_latency_ms: 600,
    key_release_delay_ms: overrides.key_release_delay_ms ?? null,
    local_encrypt_ms: 50,
    local_decrypt_ms: overrides.pass ? 30 : null,
    plaintext_match: overrides.pass,
    api_decrypt_commitment_match: overrides.pass,
    poll_attempts: overrides.pass ? 2 : 22,
    http_5xx_seen: 0,
    sanitized_error: overrides.pass ? null : 'HTTP 404',
    crypto_engine: 'pure-js-noble-bls12-381',
  });

  // Pass intentionally unsorted runs to confirm chronological sorting
  const runs = [
    makeRun({ timestamp: '2026-12-12T14:49:48Z', pass: true, key_release_delay_ms: 5712 }),
    makeRun({ timestamp: '2026-12-08T16:42:26Z', pass: false, failed_stage: 'poll_decryption_key' }),
    makeRun({ timestamp: '2026-12-11T23:31:40Z', pass: true, key_release_delay_ms: 6287 }),
    makeRun({ timestamp: '2026-12-11T05:54:26Z', pass: false, failed_stage: 'poll_decryption_key' }),
    makeRun({ timestamp: '2026-12-14T10:00:05Z', pass: true, key_release_delay_ms: 13328 }),
  ];

  const stats = computeCanaryRecoveryStats(runs);
  assert.equal(stats.totalRuns, 5);
  assert.equal(stats.cumulativePassCount, 3);
  assert.equal(stats.cumulativePassRatePct, 60);
  assert.equal(stats.bootnodeOutageStallCount, 2);
  assert.equal(stats.nonOutageFailureCount, 0);
  assert.equal(stats.postRecoveryTotal, 3);
  assert.equal(stats.postRecoveryPassCount, 3);
  assert.equal(stats.postRecoveryPassRatePct, 100);
  assert.equal(stats.postRecoveryConsecutivePasses, 3);
  assert.equal(stats.firstPostRecoveryTimestamp, '2026-12-11T23:31:40Z');
  assert.equal(stats.exceededRevealThresholdCount, 0);
  assert.equal(stats.maxObservedReleaseDelayMs, 13328);

  // Verify trailing consecutive streak and >=30s threshold count if a post-recovery failure + exact 30s/slow passes occur
  const withPostFailure = [
    ...runs,
    makeRun({ timestamp: '2026-12-15T00:00:00Z', pass: false, failed_stage: 'register_identity' }),
    makeRun({ timestamp: '2026-12-15T06:00:00Z', pass: true, key_release_delay_ms: 30_000 }),
    makeRun({ timestamp: '2026-12-15T12:00:00Z', pass: true, key_release_delay_ms: 34_500 }),
  ];
  const stats2 = computeCanaryRecoveryStats(withPostFailure);
  assert.equal(stats2.postRecoveryTotal, 6);
  assert.equal(stats2.postRecoveryPassCount, 5);
  assert.equal(stats2.postRecoveryPassRatePct, 83.33);
  assert.equal(stats2.postRecoveryConsecutivePasses, 2);
  assert.equal(stats2.nonOutageFailureCount, 1);
  assert.equal(stats2.exceededRevealThresholdCount, 2);
  assert.equal(stats2.maxObservedReleaseDelayMs, 34_500);
});
