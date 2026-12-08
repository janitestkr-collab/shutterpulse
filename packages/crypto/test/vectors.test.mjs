import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encryptData,
  decryptData,
  computeIdentityP1,
  generateRandomHex32,
  hexToBytes,
  bytesToHex,
  utf8ToHex,
  hexToUtf8,
  verifyShutterVector,
} from '../src/index.js';
import { OFFICIAL_SHUTTER_VECTORS } from '../src/vectors.js';

test('Official @shutter-network/shutter-sdk vector suite has exactly 18 vectors', () => {
  assert.equal(OFFICIAL_SHUTTER_VECTORS.length, 18);
});

for (const vector of OFFICIAL_SHUTTER_VECTORS) {
  test(`Official vector [${vector.id}] ${vector.name}: ${vector.description}`, () => {
    const result = verifyShutterVector(vector);
    assert.equal(
      result.pass,
      true,
      `Vector ${vector.name} failed: ${result.error ?? `expected ${result.expected.slice(0, 64)}, got ${String(result.actual).slice(0, 64)}`}`,
    );
    assert.equal(result.actual.toLowerCase(), vector.test_data.expected.toLowerCase());
  });
}

test('Hex and UTF-8 helpers round-trip cleanly and reject malformed hex', () => {
  const bytes = hexToBytes('0xdeadbeef');
  assert.deepEqual(bytes, new Uint8Array([0xde, 0xad, 0xbe, 0xef]));
  assert.equal(bytesToHex(bytes), '0xdeadbeef');
  assert.deepEqual(hexToBytes('0x'), new Uint8Array([]));
  assert.equal(bytesToHex(new Uint8Array([])), '0x');
  assert.deepEqual(hexToBytes('0xf'), new Uint8Array([0x0f]));

  const text = 'ShutterPulse BLS12-381 🔐';
  assert.equal(hexToUtf8(utf8ToHex(text)), text);

  assert.throws(() => hexToBytes('0xzzzz'), /Invalid hex string/);
});

test('generateRandomHex32 produces distinct 32-byte 0x hex strings', () => {
  const a = generateRandomHex32();
  const b = generateRandomHex32();
  assert.match(a, /^0x[0-9a-f]{64}$/);
  assert.match(b, /^0x[0-9a-f]{64}$/);
  assert.notEqual(a, b);
});

test('computeIdentityP1 hashes deterministically to a valid 48B compressed G1 point', () => {
  const idHex = OFFICIAL_SHUTTER_VECTORS[0].test_data.epoch_id;
  const p1 = computeIdentityP1(idHex);
  p1.assertValidity();
  const compressed = p1.toBytes(true);
  assert.equal(compressed.length, 48);
  assert.equal(bytesToHex(compressed), bytesToHex(computeIdentityP1(idHex).toBytes(true)));
});

test('encryptData auto-generates sigma when omitted and decryptData validates inputs', () => {
  const encVec = OFFICIAL_SHUTTER_VECTORS[16].test_data; // 'A message'
  const decVec = OFFICIAL_SHUTTER_VECTORS[17].test_data;
  const ciphertext = encryptData(encVec.message, encVec.epoch_id, encVec.eon_public_key);
  const decrypted = decryptData(ciphertext, decVec.epoch_secret_key);
  assert.equal(decrypted.toLowerCase(), encVec.message.toLowerCase());

  assert.throws(
    () => encryptData('0x1234', encVec.epoch_id, encVec.eon_public_key, '0x1234'),
    /sigma must be 32 bytes/,
  );
  assert.throws(() => decryptData('0x031234', decVec.epoch_secret_key), /Invalid ciphertext length/);
  assert.throws(
    () => decryptData('0x02' + decVec.cipher.slice(4), decVec.epoch_secret_key),
    /Unsupported ciphertext version/,
  );
});
