import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateEventTrigger,
  parseEventSignature,
  parseShutterApiError,
  sanitizeErrorText,
  csvSafeCell,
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
