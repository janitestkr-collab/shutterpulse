import { bls12_381 } from '@noble/curves/bls12-381.js';
import { keccak_256 } from '@noble/hashes/sha3.js';

const BLS_SUBGROUP_ORDER = bls12_381.fields.Fr.ORDER;
const DST_G1 = new TextEncoder().encode('SHUTTER_V01_BLS12381G1_XMD:SHA-256_SSWU_RO_');
const VERSION_ID = 0x03;
const HEX_REGEX = /^[0-9a-fA-F]*$/;

/**
 * Convert a 0x-prefixed (or unprefixed) hex string into Uint8Array.
 * Pure Web-standard implementation (0 Node.js built-ins).
 */
export function hexToBytes(hex) {
  if (typeof hex !== 'string') {
    throw new TypeError('Expected hex string');
  }
  const clean = hex.startsWith('0x') || hex.startsWith('0X') ? hex.slice(2) : hex;
  if (!HEX_REGEX.test(clean)) {
    throw new Error('Invalid hex string: contains non-hexadecimal characters');
  }
  const padded = clean.length % 2 === 1 ? '0' + clean : clean;
  const out = new Uint8Array(padded.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(padded.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Convert a Uint8Array into a lowercase 0x-prefixed hex string.
 */
export function bytesToHex(bytes) {
  if (!(bytes instanceof Uint8Array)) {
    throw new TypeError('Expected Uint8Array');
  }
  let out = '0x';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

/**
 * Encode a UTF-8 string to a 0x-prefixed hex string.
 */
export function utf8ToHex(text) {
  return bytesToHex(new TextEncoder().encode(text));
}

/**
 * Decode a 0x-prefixed hex string to a UTF-8 string.
 */
export function hexToUtf8(hex) {
  return new TextDecoder().decode(hexToBytes(hex));
}

/**
 * Generate 32 cryptographically secure random bytes as a 0x-prefixed 64-hex string.
 * Uses Web Crypto API (globalThis.crypto.getRandomValues) — zero Node built-ins.
 */
export function generateRandomHex32() {
  if (!globalThis.crypto || typeof globalThis.crypto.getRandomValues !== 'function') {
    throw new Error('Web Crypto getRandomValues is unavailable in this runtime');
  }
  const buf = new Uint8Array(32);
  globalThis.crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

function bytesToBigInt(bytes) {
  let val = 0n;
  for (let i = 0; i < bytes.length; i++) {
    val = (val << 8n) | BigInt(bytes[i]);
  }
  return val;
}

function fpTo48BE(val) {
  const out = new Uint8Array(48);
  let v = val;
  for (let i = 47; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

/**
 * Serialize an Fp12 element in blst's to_bendian() canonical 576-byte order.
 * blst represents Fp12 as cubic over Fp4 (w^3 = v) whereas @noble/curves uses
 * quadratic over Fp6 (Fp2 -> Fp6 -> Fp12); mapping interleaves (c0.cj, c1.cj).
 */
function fp12ToBendian(fp12) {
  const limbs = [
    fp12.c0.c0.c0, fp12.c0.c0.c1,
    fp12.c1.c0.c0, fp12.c1.c0.c1,
    fp12.c0.c1.c0, fp12.c0.c1.c1,
    fp12.c1.c1.c0, fp12.c1.c1.c1,
    fp12.c0.c2.c0, fp12.c0.c2.c1,
    fp12.c1.c2.c0, fp12.c1.c2.c1,
  ];
  const out = new Uint8Array(576);
  for (let i = 0; i < 12; i++) {
    out.set(fpTo48BE(limbs[i]), i * 48);
  }
  return out;
}

function hash2(fp12) {
  const bendian = fp12ToBendian(fp12);
  const preimage = new Uint8Array(577);
  preimage[0] = 0x02;
  preimage.set(bendian, 1);
  return keccak_256(preimage);
}

function hash3(sigmaBytes, msgBytes) {
  const preimage = new Uint8Array(1 + sigmaBytes.length + msgBytes.length);
  preimage[0] = 0x03;
  preimage.set(sigmaBytes, 1);
  preimage.set(msgBytes, 1 + sigmaBytes.length);
  const digest = keccak_256(preimage);
  return bytesToBigInt(digest) % BLS_SUBGROUP_ORDER;
}

function hash4(bytes) {
  const preimage = new Uint8Array(1 + bytes.length);
  preimage[0] = 0x04;
  preimage.set(bytes, 1);
  return keccak_256(preimage);
}

function xorBytes(a, b) {
  if (a.length !== b.length) {
    throw new Error('Length mismatch in xorBytes');
  }
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) {
    out[i] = a[i] ^ b[i];
  }
  return out;
}

function computeBlockKey(sigma, index) {
  // Minimal big-endian uint32 representation (0 -> [0x00], 1 -> [0x01], 256 -> [0x01, 0x00])
  const buf = [
    (index >>> 24) & 0xff,
    (index >>> 16) & 0xff,
    (index >>> 8) & 0xff,
    index & 0xff,
  ];
  let start = 0;
  while (start < 3 && buf[start] === 0) start++;
  const suffixLen = 4 - start;
  const preimage = new Uint8Array(sigma.length + suffixLen);
  preimage.set(sigma, 0);
  for (let i = 0; i < suffixLen; i++) {
    preimage[sigma.length + i] = buf[start + i];
  }
  return hash4(preimage);
}

function padMessage(msgBytes) {
  const blockSize = 32;
  const padLen = blockSize - (msgBytes.length % blockSize);
  const padded = new Uint8Array(msgBytes.length + padLen);
  padded.set(msgBytes, 0);
  padded.fill(padLen, msgBytes.length);
  return padded;
}

function unpadMessage(padded) {
  if (padded.length === 0 || padded.length % 32 !== 0) {
    throw new Error(`Invalid padded ciphertext length: ${padded.length}`);
  }
  const padLen = padded[padded.length - 1];
  if (padLen === 0 || padLen > 32 || padLen > padded.length) {
    throw new Error(`Invalid padding length: ${padLen}`);
  }
  for (let i = padded.length - padLen; i < padded.length; i++) {
    if (padded[i] !== padLen) {
      throw new Error('Invalid padding bytes (wrong decryption key or corrupted ciphertext)');
    }
  }
  return padded.slice(0, padded.length - padLen);
}

/**
 * Hash a Shutter identity preimage onto BLS12-381 G1 using Shutter's exact v01 DST.
 */
export function computeIdentityP1(identityPreimageHex) {
  const raw = hexToBytes(identityPreimageHex);
  const preimage = new Uint8Array(1 + raw.length);
  preimage[0] = 0x01;
  preimage.set(raw, 1);
  return bls12_381.G1.hashToCurve(preimage, { DST: DST_G1 });
}

/**
 * Shutter v03 BLS12-381 threshold encryption.
 * Wire format: 0x03 || c1 (96B compressed G2) || c2 (32B) || c3 (N*32B PKCS7-32 padded).
 */
export function encryptData(msgHex, identityPreimageHex, eonKeyHex, sigmaHex) {
  const msgBytes = hexToBytes(msgHex);
  const resolvedSigmaHex = sigmaHex !== undefined ? sigmaHex : generateRandomHex32();
  const sigmaBytes = hexToBytes(resolvedSigmaHex);
  if (sigmaBytes.length !== 32) {
    throw new Error('sigma must be 32 bytes');
  }

  const identityG1 = computeIdentityP1(identityPreimageHex);
  const eonKeyG2 = bls12_381.G2.Point.fromBytes(hexToBytes(eonKeyHex));
  eonKeyG2.assertValidity();

  const r = hash3(sigmaBytes, msgBytes);
  const c1 = bls12_381.G2.Point.BASE.multiply(r).toBytes(true); // 96B compressed G2

  // Pairing bilinearity optimization: e(identityG1, eonKeyG2)^r === e(identityG1 * r, eonKeyG2)
  const gtPow = bls12_381.pairing(identityG1.multiply(r), eonKeyG2, true);
  const c2 = xorBytes(sigmaBytes, hash2(gtPow));

  const padded = padMessage(msgBytes);
  const blockCount = padded.length / 32;
  const out = new Uint8Array(1 + 96 + 32 + padded.length);
  out[0] = VERSION_ID;
  out.set(c1, 1);
  out.set(c2, 97);

  for (let i = 0; i < blockCount; i++) {
    const key = computeBlockKey(sigmaBytes, i);
    const block = padded.subarray(i * 32, (i + 1) * 32);
    out.set(xorBytes(key, block), 129 + i * 32);
  }
  return bytesToHex(out);
}

/**
 * Shutter v03 BLS12-381 threshold decryption using an epoch decryption key (G1 point).
 */
export function decryptData(encryptedMessageHex, epochSecretKeyHex) {
  const bytes = hexToBytes(encryptedMessageHex);
  if (bytes.length < 1 + 96 + 32 + 32 || (bytes.length - 129) % 32 !== 0) {
    throw new Error('Invalid ciphertext length');
  }
  if (bytes[0] !== VERSION_ID) {
    throw new Error(`Unsupported ciphertext version: ${bytes[0]}`);
  }
  const c1Bytes = bytes.subarray(1, 97);
  const c2 = bytes.subarray(97, 129);
  const c3 = bytes.subarray(129);

  const c1G2 = bls12_381.G2.Point.fromBytes(c1Bytes);
  c1G2.assertValidity();
  const skG1 = bls12_381.G1.Point.fromBytes(hexToBytes(epochSecretKeyHex));
  skG1.assertValidity();

  const gt = bls12_381.pairing(skG1, c1G2, true);
  const sigma = xorBytes(c2, hash2(gt));

  const blockCount = c3.length / 32;
  const decrypted = new Uint8Array(c3.length);
  for (let i = 0; i < blockCount; i++) {
    const key = computeBlockKey(sigma, i);
    const block = c3.subarray(i * 32, (i + 1) * 32);
    decrypted.set(xorBytes(block, key), i * 32);
  }
  return bytesToHex(unpadMessage(decrypted));
}

/**
 * Verify a single official @shutter-network/shutter-sdk test vector.
 */
export function verifyShutterVector(vector) {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    let actual;
    if (vector.type === 'encryption') {
      const { message, eon_public_key, epoch_id, sigma } = vector.test_data;
      actual = encryptData(message, epoch_id, eon_public_key, sigma);
    } else if (vector.type === 'decryption') {
      const { cipher, epoch_secret_key } = vector.test_data;
      actual = decryptData(cipher, epoch_secret_key);
    } else {
      throw new Error(`Unknown Shutter vector type: ${String(vector.type)}`);
    }
    const durationMs = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started).toFixed(2));
    const expected = vector.test_data.expected;
    const pass = actual.toLowerCase() === expected.toLowerCase();
    return {
      id: vector.id,
      name: vector.name,
      type: vector.type,
      description: vector.description,
      pass,
      expected,
      actual,
      durationMs,
    };
  } catch (err) {
    const durationMs = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started).toFixed(2));
    return {
      id: vector.id,
      name: vector.name,
      type: vector.type,
      description: vector.description,
      pass: false,
      expected: vector.test_data?.expected ?? '',
      actual: null,
      durationMs,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
