#!/usr/bin/env node
import {
  decryptData,
  encryptData,
  generateRandomHex32,
  hexToUtf8,
  utf8ToHex,
} from '@shutterpulse/crypto';
import {
  SHUTTER_NETWORKS,
  parseShutterApiError,
  sanitizeErrorText,
} from '@shutterpulse/shared';

function parseArgs(argv) {
  const opts = {
    leadSec: Number(process.env.LEAD_SEC || 65),
    pollMaxSec: Number(process.env.POLL_MAX_SEC || 120),
    pollIntervalSec: Number(process.env.POLL_INTERVAL_SEC || 5),
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--lead-sec' && argv[i + 1]) {
      opts.leadSec = Number(argv[++i]);
    } else if (arg === '--poll-max-sec' && argv[i + 1]) {
      opts.pollMaxSec = Number(argv[++i]);
    } else if (arg === '--poll-interval-sec' && argv[i + 1]) {
      opts.pollIntervalSec = Number(argv[++i]);
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    }
  }
  return opts;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchWithRetry(url, init = {}, retries = 2, timeoutMs = 15_000) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { ...init, signal: controller.signal });
      const text = await resp.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        // handled by caller / parseShutterApiError
      }
      return { status: resp.status, ok: resp.ok, json, text };
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await sleep(1000 * (attempt + 1));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

function summarizeHttpFailure(status, text, json) {
  if (json && typeof json === 'object') {
    const desc = json.description || json.message || json.error;
    const meta = json.metadata;
    if (desc) {
      return sanitizeErrorText(`HTTP ${status}: ${desc}${meta ? ` (${meta})` : ''}`);
    }
  }
  const parsed = parseShutterApiError(text, status);
  if (parsed.messages.length > 0) {
    return sanitizeErrorText(`HTTP ${status}: ${parsed.messages[0]}`);
  }
  return sanitizeErrorText(`HTTP ${status}: ${text}`) || `HTTP ${status}`;
}

async function runCanary() {
  const opts = parseArgs(process.argv.slice(2));
  const chiado = SHUTTER_NETWORKS.chiado;
  const startedIso = new Date().toISOString();
  const runId = `canary-${startedIso.replace(/[:.]/g, '-')}`;
  const plaintext = `ShutterPulse E2E BLS12-381 Canary | ${runId}`;
  const msgHex = utf8ToHex(plaintext);
  const identityPrefix = generateRandomHex32();
  const sigmaHex = generateRandomHex32();
  const decryptionTimestamp = Math.floor(Date.now() / 1000) + opts.leadSec;

  const record = {
    run_id: runId,
    timestamp: startedIso,
    network: 'chiado',
    pass: false,
    failed_stage: null,
    eon: null,
    identity: null,
    tx_hash: null,
    lead_sec: opts.leadSec,
    decryption_timestamp: decryptionTimestamp,
    get_data_latency_ms: null,
    register_latency_ms: null,
    key_release_delay_ms: null,
    local_encrypt_ms: null,
    local_decrypt_ms: null,
    plaintext_match: false,
    api_decrypt_commitment_match: false,
    poll_attempts: 0,
    http_5xx_seen: 0,
    sanitized_error: null,
    crypto_engine: 'pure-js-noble-bls12-381',
  };

  console.error(
    `[canary] Starting ${runId} on Chiado (lead=${opts.leadSec}s, poll_max=${opts.pollMaxSec}s, interval=${opts.pollIntervalSec}s)`,
  );

  let eonKey = null;
  let ciphertextHex = null;

  // Step 1: POST /api/time/register_identity
  try {
    const t0 = performance.now();
    const regRes = await fetchWithRetry(
      `${chiado.apiBase}/time/register_identity`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decryptionTimestamp, identityPrefix }),
      },
      2,
      20_000,
    );
    record.register_latency_ms = Math.round(performance.now() - t0);
    if (regRes.status >= 500) record.http_5xx_seen++;

    if (!regRes.ok || !regRes.json?.message?.identity || !regRes.json?.message?.eon_key) {
      record.failed_stage = 'register_identity';
      record.sanitized_error = summarizeHttpFailure(regRes.status, regRes.text, regRes.json);
      console.error(`[canary] Step 1 FAILED (register_identity): ${record.sanitized_error}`);
      return record;
    }

    const msg = regRes.json.message;
    record.eon = typeof msg.eon === 'number' ? msg.eon : null;
    record.identity = msg.identity;
    record.tx_hash = msg.tx_hash ?? null;
    eonKey = msg.eon_key;
    console.error(
      `[canary] Step 1 OK: register_identity HTTP ${regRes.status} (${record.register_latency_ms}ms) eon=${record.eon} tx=${record.tx_hash}`,
    );
  } catch (err) {
    record.failed_stage = 'register_identity';
    record.sanitized_error = sanitizeErrorText(err instanceof Error ? err.message : String(err));
    console.error(`[canary] Step 1 ERROR: ${record.sanitized_error}`);
    return record;
  }

  // Step 2: GET /api/time/get_data_for_encryption -> assert identity & eon_key match
  try {
    const t0 = performance.now();
    const getRes = await fetchWithRetry(
      `${chiado.apiBase}/time/get_data_for_encryption?address=${chiado.signerAddress}&identityPrefix=${identityPrefix}`,
      { method: 'GET' },
      2,
      15_000,
    );
    record.get_data_latency_ms = Math.round(performance.now() - t0);
    if (getRes.status >= 500) record.http_5xx_seen++;

    if (!getRes.ok || !getRes.json?.message) {
      record.failed_stage = 'get_data';
      record.sanitized_error = summarizeHttpFailure(getRes.status, getRes.text, getRes.json);
      console.error(`[canary] Step 2 FAILED (get_data): ${record.sanitized_error}`);
      return record;
    }

    const { identity: derivedIdentity, eon_key: derivedEonKey } = getRes.json.message;
    if (
      String(derivedIdentity).toLowerCase() !== String(record.identity).toLowerCase() ||
      String(derivedEonKey).toLowerCase() !== String(eonKey).toLowerCase()
    ) {
      record.failed_stage = 'get_data';
      record.sanitized_error = 'Mismatch between register_identity and get_data_for_encryption (identity or eon_key)';
      console.error(`[canary] Step 2 FAILED: ${record.sanitized_error}`);
      return record;
    }
    console.error(
      `[canary] Step 2 OK: get_data_for_encryption HTTP ${getRes.status} (${record.get_data_latency_ms}ms) — identity & eon_key match`,
    );
  } catch (err) {
    record.failed_stage = 'get_data';
    record.sanitized_error = sanitizeErrorText(err instanceof Error ? err.message : String(err));
    console.error(`[canary] Step 2 ERROR: ${record.sanitized_error}`);
    return record;
  }

  // Step 3: Local real BLS12-381 encryptData
  try {
    const t0 = performance.now();
    ciphertextHex = encryptData(msgHex, record.identity, eonKey, sigmaHex);
    record.local_encrypt_ms = Number((performance.now() - t0).toFixed(2));
    console.error(
      `[canary] Step 3 OK: local BLS12-381 encryptData (${record.local_encrypt_ms}ms, ${(ciphertextHex.length - 2) / 2} bytes)`,
    );
  } catch (err) {
    record.failed_stage = 'encrypt';
    record.sanitized_error = sanitizeErrorText(err instanceof Error ? err.message : String(err));
    console.error(`[canary] Step 3 ERROR: ${record.sanitized_error}`);
    return record;
  }

  // Step 4: Wait until decryptionTimestamp, then poll GET /api/time/get_decryption_key
  const unlockAtMs = decryptionTimestamp * 1000;
  const initialWaitMs = Math.max(0, unlockAtMs - Date.now());
  if (initialWaitMs > 0) {
    console.error(
      `[canary] Step 4: waiting ${(initialWaitMs / 1000).toFixed(1)}s until unlock ts=${decryptionTimestamp}...`,
    );
    await sleep(initialWaitMs);
  }

  let decryptionKey = null;
  let keyReleasedAtMs = null;
  let lastSanitizedPollError = null;
  const pollDeadlineMs = Date.now() + opts.pollMaxSec * 1000;

  while (Date.now() <= pollDeadlineMs) {
    record.poll_attempts++;
    try {
      const pollRes = await fetchWithRetry(
        `${chiado.apiBase}/time/get_decryption_key?identity=${record.identity}`,
        { method: 'GET' },
        1,
        12_000,
      );
      if (pollRes.status >= 500) {
        record.http_5xx_seen++;
      }
      if (pollRes.ok && pollRes.json?.message?.decryption_key) {
        decryptionKey = pollRes.json.message.decryption_key;
        keyReleasedAtMs = Date.now();
        console.error(`[canary] Step 4 OK: key released on poll #${record.poll_attempts}`);
        break;
      }
      lastSanitizedPollError = summarizeHttpFailure(pollRes.status, pollRes.text, pollRes.json);
      console.error(
        `[canary] Poll #${record.poll_attempts} (+${Math.round((Date.now() - unlockAtMs) / 1000)}s): ${lastSanitizedPollError}`,
      );
    } catch (err) {
      lastSanitizedPollError = sanitizeErrorText(err instanceof Error ? err.message : String(err));
      console.error(`[canary] Poll #${record.poll_attempts} network error: ${lastSanitizedPollError}`);
    }

    if (Date.now() + opts.pollIntervalSec * 1000 > pollDeadlineMs) {
      break;
    }
    await sleep(opts.pollIntervalSec * 1000);
  }

  if (!decryptionKey || keyReleasedAtMs === null) {
    record.failed_stage = 'poll_decryption_key';
    record.sanitized_error = sanitizeErrorText(
      `Decryption key not released within ${opts.pollMaxSec}s past unlock (polls=${record.poll_attempts}, 5xx=${record.http_5xx_seen}${
        lastSanitizedPollError ? `; last=${lastSanitizedPollError}` : ''
      })`,
    );
    console.error(`[canary] Step 4 STALLED: ${record.sanitized_error}`);
    return record;
  }

  record.key_release_delay_ms = keyReleasedAtMs - unlockAtMs;

  // Step 5: Local BLS12-381 decryptData + verify plaintext + cross-check /api/decrypt_commitment
  try {
    const t0 = performance.now();
    const decryptedHex = decryptData(ciphertextHex, decryptionKey);
    record.local_decrypt_ms = Number((performance.now() - t0).toFixed(2));
    const decryptedText = hexToUtf8(decryptedHex);
    record.plaintext_match = decryptedText === plaintext;
    console.error(
      `[canary] Step 5 OK: local BLS12-381 decryptData (${record.local_decrypt_ms}ms) plaintext_match=${record.plaintext_match}`,
    );
  } catch (err) {
    record.failed_stage = 'decrypt';
    record.sanitized_error = sanitizeErrorText(err instanceof Error ? err.message : String(err));
    console.error(`[canary] Step 5 ERROR: ${record.sanitized_error}`);
    return record;
  }

  if (!record.plaintext_match) {
    record.failed_stage = 'verify_plaintext';
    record.sanitized_error = 'Local BLS12-381 decrypted plaintext did not match original canary message';
    return record;
  }

  try {
    const dcRes = await fetchWithRetry(
      `${chiado.apiBase}/decrypt_commitment?identity=${record.identity}&encryptedCommitment=${ciphertextHex}`,
      { method: 'GET' },
      1,
      12_000,
    );
    if (dcRes.status >= 500) record.http_5xx_seen++;
    if (dcRes.ok && typeof dcRes.json?.message === 'string') {
      record.api_decrypt_commitment_match = hexToUtf8(dcRes.json.message) === plaintext;
    }
    console.error(
      `[canary] Step 5b cross-check /api/decrypt_commitment HTTP ${dcRes.status} match=${record.api_decrypt_commitment_match}`,
    );
  } catch (err) {
    console.error(
      `[canary] Step 5b cross-check warning: ${sanitizeErrorText(err instanceof Error ? err.message : String(err))}`,
    );
  }

  record.pass = record.plaintext_match;
  record.failed_stage = null;
  record.sanitized_error = null;
  return record;
}

async function postToIngest(record, opts) {
  if (opts.dryRun) {
    console.error('[canary] --dry-run set: skipping POST /api/canary/ingest');
    return;
  }
  const ingestBase = process.env.SHUTTERPULSE_INGEST_URL?.trim();
  const secret = process.env.CANARY_INGEST_SECRET?.trim();
  if (!ingestBase || !secret) {
    console.error('[canary] SHUTTERPULSE_INGEST_URL or CANARY_INGEST_SECRET not set: skipping ingest POST');
    return;
  }

  const endpoint = ingestBase.endsWith('/api/canary/ingest')
    ? ingestBase
    : `${ingestBase.replace(/\/+$/, '')}/api/canary/ingest`;

  try {
    const res = await fetchWithRetry(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${secret}`,
        },
        body: JSON.stringify(record),
      },
      2,
      15_000,
    );
    console.error(`[canary] Ingest POST ${endpoint} -> HTTP ${res.status}`);
  } catch (err) {
    console.error(
      `[canary] Ingest POST failed: ${sanitizeErrorText(err instanceof Error ? err.message : String(err))}`,
    );
  }
}

const opts = parseArgs(process.argv.slice(2));
const record = await runCanary();
await postToIngest(record, opts);

// Emit exact CanaryRunRecord JSON on stdout
process.stdout.write(JSON.stringify(record, null, 2) + '\n');
// Always exit 0 so scheduled CI telemetry reports Chiado degradation honestly without spam alerts
process.exit(0);
