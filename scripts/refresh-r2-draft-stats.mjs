#!/usr/bin/env node
/**
 * Zero-key two-GET R2 evidence snapshot generator and draft verifier.
 *
 * Usage:
 *   node scripts/refresh-r2-draft-stats.mjs
 *   node scripts/refresh-r2-draft-stats.mjs --check
 *
 * Contract:
 * - Zero API keys, zero external dependencies (Node 20+ ESM built-ins only).
 * - Fetches ONLY /api/report/r2-evidence.json (R) and /api/overview (O) in parallel.
 * - Default mode writes ONLY the rendered Section 6 snapshot block to stdout (0 file writes).
 * - On any validation/network failure, emits 0 bytes to stdout, writes `HOLD <category> <target>`
 *   to stderr (zero raw response dumps / sensitive values), and exits with code 1.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const R2_EVIDENCE_URL =
  'https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev/api/report/r2-evidence.json';
export const OVERVIEW_URL =
  'https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev/api/overview';
export const SLA_EXPORT_URL =
  'https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev/api/export/sla?format=json';
export const EXPLORER_TX_BASE = 'https://gnosis-chiado.blockscout.com/tx/';

export const EXPECTED_PAYMENT_ADDRESS = '0xb1b48f550a7E1Fbf618379f4C8eC4642bF953586';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const DEFAULT_DRAFT_PATH = path.resolve(
  __dirname,
  '..',
  'docs',
  'SHUTTER_R2_SUBMISSION_DRAFT.md',
);

export const OUTAGE_START_ISO = '2026-12-07T00:00:00.000Z';
export const OUTAGE_END_ISO = '2026-12-11T23:00:00.000Z';
const OUTAGE_START_MS = Date.parse(OUTAGE_START_ISO);
const OUTAGE_END_MS = Date.parse(OUTAGE_END_ISO);

const REQUEST_TIMEOUT_MS = 10_000;
const RETRY_DELAY_MS = 35_000;
const MAX_FUTURE_SKEW_MS = 5_000;
const MAX_GENERATED_AGE_MS = 120_000;
const MAX_PAIR_DRIFT_MS = 90_000;
const MAX_PULSE_AGE_MS = 45 * 60_000;
const MAX_CANARY_STALE_MS = 24 * 60 * 60_000;
const MAX_CHECK_BLOCK_AGE_MS = 5 * 60_000;
const HISTORY_CAPACITY = 48;
const NOTICE_AT_MS = 30_000;

const STRICT_UTC_ISO_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/;
const UTC_DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;

const PRE_KEY_FAILURES = new Set(['register_identity', 'get_data', 'encrypt']);
const POST_KEY_FAILURES = new Set(['decrypt', 'verify_plaintext']);
const RELEASE_ELIGIBLE_OUTCOMES = new Set(['decrypted', 'decrypt', 'verify_plaintext']);
const VALID_OUTCOMES = new Set([
  'decrypted',
  'register_identity',
  'get_data',
  'encrypt',
  'poll_decryption_key',
  'decrypt',
  'verify_plaintext',
]);
const KNOWN_FAILED_STAGES = new Set([
  'register_identity',
  'get_data',
  'encrypt',
  'poll_decryption_key',
  'decrypt',
  'verify_plaintext',
]);

const RETRYABLE_CATEGORIES = new Set([
  'clock_drift',
  'stale_generated',
  'stale_pulse',
  'latest_run_mismatch',
  'rollup_count_mismatch',
]);

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const OFFICIAL_HEADINGS = [
  '### 1. Title',
  '### 2. Requested award',
  '### 3. Summary',
  '### 4. Contribution and authorship',
  '### 5. Workstream connection',
  '### 6. Evidence',
  '### 7. Result and next decision',
  '### 8. Compensation and conflict disclosure',
  '### 9. Requested award rationale',
  '### 10. Contact and payment details',
];

const STALE_OUTSIDE_PATTERNS = [
  /\bDay\s+\d+\b/i,
  /\b\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*UTC\b/i,
  /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\b/,
  /\b\d{4}-\d{2}-\d{2}\s+to\s+\d{4}-\d{2}-\d{2}\b/,
  /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2}\s*[-–]\s*\d{1,2}\b/i,
  /\b\d+\s*\/\s*\d+\b/,
  /\b\d+(?:\.\d+)?\s*%/,
  /\b\d[\d,]*(?:\.\d+)?\s*ms\b/i,
  /\bencryption-data\s+checks\b/i,
  /\binvalid-trigger\s+probes\b/i,
  /\bprobes?\b/i,
  /\bmulti-JSON\b/i,
  /\binconclusive\s+results?\b/i,
  /\b5xx\b/i,
  /\bpost-recovery\b/i,
  /\bpre-outage\b/i,
  /\boutage\s+window\b/i,
  /\b(?:median|p50|p90|p99)\b/i,
  /\bcanar(?:y|ies)\b/i,
  /\bAPI\s+match(?:es)?\b/i,
  /\b(?:timed|observed)\s+releases?\b/i,
  /\blongest\s+\d/i,
  /\b6\.29\s*s(?:econds?)?\b/i,
  /\b13\.33\s*s(?:econds?)?\b/i,
];

export class HoldError extends Error {
  constructor(category, target, retryable = false) {
    super(`HOLD ${category} ${target}`);
    this.name = 'HoldError';
    this.category = category;
    this.target = target;
    this.retryable = retryable;
  }
}

function hold(category, target, retryable = false) {
  throw new HoldError(category, target, retryable);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isSafeNonNegInt(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function parseStrictUtcIso(value) {
  if (typeof value !== 'string') return null;
  const m = STRICT_UTC_ISO_RE.exec(value);
  if (!m) return null;

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  const frac = m[7] ? Number(m[7].padEnd(3, '0')) : 0;

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) return null;

  const d = new Date(Date.UTC(year, month - 1, day, hour, minute, second, frac));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day ||
    d.getUTCHours() !== hour ||
    d.getUTCMinutes() !== minute ||
    d.getUTCSeconds() !== second ||
    d.getUTCMilliseconds() !== frac
  ) {
    return null;
  }

  return {
    ms: d.getTime(),
    canonical: d.toISOString(),
    dateKey: `${m[1]}-${m[2]}-${m[3]}`,
  };
}

function parseUtcDateOnly(value) {
  if (typeof value !== 'string') return null;
  const m = UTC_DATE_ONLY_RE.exec(value);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return { ms: d.getTime(), year, month, day, raw: value };
}

function getHeader(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === 'function') {
    return headers.get(name);
  }
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return String(v);
  }
  return null;
}

function hasJsonMediaType(contentType) {
  if (typeof contentType !== 'string') return false;
  const mediaType = contentType.split(';')[0].trim().toLowerCase();
  return mediaType === 'application/json';
}

function hasNoStoreCacheControl(cacheControl) {
  if (typeof cacheControl !== 'string') return false;
  return cacheControl
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .includes('no-store');
}

async function fetchJsonEndpoint(fetchImpl, url, label, requireR2Headers) {
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      redirect: 'error',
      cache: 'no-store',
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const isTimeout =
      err &&
      typeof err === 'object' &&
      (err.name === 'TimeoutError' || err.name === 'AbortError');
    hold(isTimeout ? 'timeout' : 'network', label);
  }

  if (!response || typeof response.status !== 'number') {
    hold('network', label);
  }

  if (response.status !== 200) {
    hold('http_status', `${label}:${response.status}`);
  }

  if (requireR2Headers) {
    if (typeof response.url !== 'string' || response.url !== url) {
      hold('final_url', label);
    }
    const cc = getHeader(response.headers, 'cache-control');
    if (!hasNoStoreCacheControl(cc)) {
      hold('cache_control', label);
    }
  }

  const ct = getHeader(response.headers, 'content-type');
  if (!hasJsonMediaType(ct)) {
    hold('content_type', label);
  }

  let bodyText;
  try {
    bodyText = await response.text();
  } catch {
    hold('body_read', label);
  }

  if (typeof bodyText !== 'string' || bodyText.trim().length === 0) {
    hold('invalid_json', label);
  }

  let parsed;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    hold('invalid_json', label);
  }

  if (!isPlainObject(parsed)) {
    hold('invalid_json', label);
  }

  return parsed;
}

export async function fetchPair(fetchImpl = globalThis.fetch, now = () => Date.now()) {
  if (typeof fetchImpl !== 'function') {
    hold('config', 'fetchImpl');
  }
  const [R, O] = await Promise.all([
    fetchJsonEndpoint(fetchImpl, R2_EVIDENCE_URL, 'r2-evidence.json', true),
    fetchJsonEndpoint(fetchImpl, OVERVIEW_URL, 'overview', false),
  ]);
  const fetchedAtMs = typeof now === 'function' ? now() : Number(now);
  if (!Number.isFinite(fetchedAtMs)) {
    hold('config', 'now');
  }
  return { R, O, fetchedAtMs };
}

function computeCohortFromRows(rows) {
  let decrypted = 0;
  let apiMatched = 0;
  let preKeyFailures = 0;
  let pollStalls = 0;
  let postKeyFailures = 0;
  let unknown = 0;
  const times = [];

  for (const row of rows) {
    if (row.outcome === 'decrypted') {
      decrypted++;
      if (row.apiMatched) apiMatched++;
    } else if (PRE_KEY_FAILURES.has(row.outcome)) {
      preKeyFailures++;
    } else if (row.outcome === 'poll_decryption_key') {
      pollStalls++;
    } else if (POST_KEY_FAILURES.has(row.outcome)) {
      postKeyFailures++;
    } else {
      unknown++;
    }

    if (row.releaseMs !== null) {
      times.push(row.releaseMs);
    }
  }

  const total = rows.length;
  const passRatePct = total > 0 ? Math.round((10_000 * decrypted) / total) / 100 : null;

  times.sort((a, b) => a - b);
  const n = times.length;
  const untimed = decrypted + postKeyFailures - n;

  let release;
  if (n === 0) {
    release = {
      n: 0,
      untimed,
      medianMs: null,
      maxMs: null,
      atOrAbove30s: 0,
    };
  } else {
    const lo = times[Math.floor((n - 1) / 2)];
    const hi = times[Math.floor(n / 2)];
    const medianMs = lo + (hi - lo) / 2;
    const maxMs = times[n - 1];
    let atOrAbove30s = 0;
    for (const v of times) {
      if (v >= NOTICE_AT_MS) atOrAbove30s++;
    }
    release = {
      n,
      untimed,
      medianMs,
      maxMs,
      atOrAbove30s,
    };
  }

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

function assertCohortMatches(actual, expected, label) {
  if (!isPlainObject(actual) || !isPlainObject(actual.release)) {
    hold('schema', `R.${label}`);
  }
  const intFields = [
    'total',
    'decrypted',
    'apiMatched',
    'preKeyFailures',
    'pollStalls',
    'postKeyFailures',
    'unknown',
  ];
  for (const field of intFields) {
    if (actual[field] !== expected[field]) {
      hold('cohort_mismatch', `R.${label}.${field}`);
    }
  }
  if (actual.unknown !== 0) {
    hold('unknown_outcome', `R.${label}.unknown`);
  }
  if (actual.passRatePct !== undefined && actual.passRatePct !== expected.passRatePct) {
    hold('cohort_mismatch', `R.${label}.passRatePct`);
  }
  if (actual.release.untimed !== 0 || expected.release.untimed !== 0) {
    hold('untimed_release', `R.${label}.release.untimed`);
  }
  for (const field of ['n', 'medianMs', 'maxMs', 'atOrAbove30s']) {
    if (actual.release[field] !== expected.release[field]) {
      hold('release_mismatch', `R.${label}.release.${field}`);
    }
  }
}

function classifyOverviewCanaryOutcome(canary) {
  if (canary.pass === true && canary.failed_stage === null && canary.plaintext_match === true) {
    return 'decrypted';
  }
  if (
    canary.pass === false &&
    canary.plaintext_match !== true &&
    typeof canary.failed_stage === 'string' &&
    KNOWN_FAILED_STAGES.has(canary.failed_stage)
  ) {
    return canary.failed_stage;
  }
  return 'unknown';
}

export function validateAndSummarize(R, O, nowMs) {
  if (!Number.isFinite(nowMs)) {
    hold('config', 'nowMs');
  }
  if (!isPlainObject(R)) {
    hold('schema', 'R');
  }
  if ('ok' in R) {
    hold('schema', 'R.ok_wrapper');
  }
  if (!isPlainObject(O)) {
    hold('schema', 'O');
  }
  if (O.ok !== true) {
    hold('schema', 'O.ok');
  }

  // Validate top-level R schema fields
  if (R.schemaVersion !== 'shutterpulse-r2-evidence-v1') {
    hold('schema', 'R.schemaVersion');
  }
  if (R.service !== 'shutterpulse') {
    hold('schema', 'R.service');
  }
  if (R.network !== 'chiado') {
    hold('schema', 'R.network');
  }
  if (R.noticeAtMs !== NOTICE_AT_MS) {
    hold('schema', 'R.noticeAtMs');
  }

  // Timestamps & freshness checks
  const rGen = parseStrictUtcIso(R.generatedAt);
  if (!rGen) {
    hold('timestamp', 'R.generatedAt');
  }
  const oGen = parseStrictUtcIso(O.generated_at);
  if (!oGen) {
    hold('timestamp', 'O.generated_at');
  }

  if (rGen.ms - nowMs > MAX_FUTURE_SKEW_MS) {
    hold('future_timestamp', 'R.generatedAt');
  }
  if (oGen.ms - nowMs > MAX_FUTURE_SKEW_MS) {
    hold('future_timestamp', 'O.generated_at');
  }
  if (nowMs - rGen.ms > MAX_GENERATED_AGE_MS) {
    hold('stale_generated', 'R.generatedAt', true);
  }
  if (nowMs - oGen.ms > MAX_GENERATED_AGE_MS) {
    hold('stale_generated', 'O.generated_at', true);
  }
  if (Math.abs(rGen.ms - oGen.ms) > MAX_PAIR_DRIFT_MS) {
    hold('clock_drift', 'R.generatedAt|O.generated_at', true);
  }

  // History metadata checks
  if (!isPlainObject(R.history)) {
    hold('schema', 'R.history');
  }
  if (R.history.scope !== 'retained-canaries') {
    hold('schema', 'R.history.scope');
  }
  if (R.history.state !== 'observed') {
    hold('history_state', 'R.history.state');
  }
  if (R.history.capacity !== HISTORY_CAPACITY) {
    hold('schema', 'R.history.capacity');
  }
  if (!Array.isArray(R.runs)) {
    hold('schema', 'R.runs');
  }
  if (R.runs.length === 0 || R.runs.length > HISTORY_CAPACITY) {
    hold('row_count', `R.runs.length:${R.runs.length}`);
  }
  if (R.history.rowsRead !== R.runs.length) {
    hold('row_count', 'R.history.rowsRead');
  }
  if (R.history.duplicateRows !== 0) {
    hold('duplicate_rows', 'R.history.duplicateRows');
  }
  if (R.history.excludedRows !== 0) {
    hold('excluded_rows', 'R.history.excludedRows');
  }
  if (R.history.atCapacity !== (R.history.rowsRead === HISTORY_CAPACITY)) {
    hold('schema', 'R.history.atCapacity');
  }

  // Outage window check (strict UTC ISO parse + exact ms match; accepts both Z and .000Z)
  const outageStart = isPlainObject(R.outageWindow)
    ? parseStrictUtcIso(R.outageWindow.startInclusive)
    : null;
  const outageEnd = isPlainObject(R.outageWindow)
    ? parseStrictUtcIso(R.outageWindow.endInclusive)
    : null;
  if (!outageStart || !outageEnd || outageStart.ms !== OUTAGE_START_MS || outageEnd.ms !== OUTAGE_END_MS) {
    hold('schema', 'R.outageWindow');
  }

  // Validate and normalize every row in R.runs
  const normalizedRuns = [];
  const preOutageRows = [];
  const outageRows = [];
  const postRecoveryRows = [];
  const seenHashes = new Set();
  let prevTsMs = -Infinity;

  for (let i = 0; i < R.runs.length; i++) {
    const raw = R.runs[i];
    if (!isPlainObject(raw)) {
      hold('row_invalid', `R.runs[${i}]`);
    }

    const parsedStart = parseStrictUtcIso(raw.startedAt);
    if (!parsedStart) {
      hold('row_timestamp', `R.runs[${i}].startedAt`);
    }
    if (parsedStart.ms > rGen.ms || parsedStart.ms - nowMs > MAX_FUTURE_SKEW_MS) {
      hold('future_timestamp', `R.runs[${i}].startedAt`);
    }
    if (parsedStart.ms < prevTsMs) {
      hold('row_order', `R.runs[${i}].startedAt`);
    }
    prevTsMs = parsedStart.ms;

    if (raw.eon !== null && !isSafeNonNegInt(raw.eon)) {
      hold('row_invalid', `R.runs[${i}].eon`);
    }

    if (typeof raw.outcome !== 'string' || !VALID_OUTCOMES.has(raw.outcome)) {
      hold('row_outcome', `R.runs[${i}].outcome`);
    }

    if (typeof raw.apiMatched !== 'boolean') {
      hold('row_invalid', `R.runs[${i}].apiMatched`);
    }
    if (raw.outcome !== 'decrypted' && raw.apiMatched === true) {
      hold('row_invalid', `R.runs[${i}].apiMatched`);
    }

    let normalizedTxHash = null;
    if (raw.txHash === null) {
      if (raw.outcome !== 'register_identity') {
        hold('row_txhash', `R.runs[${i}].txHash`);
      }
    } else if (typeof raw.txHash === 'string' && TX_HASH_RE.test(raw.txHash)) {
      normalizedTxHash = raw.txHash.toLowerCase();
      if (seenHashes.has(normalizedTxHash)) {
        hold('duplicate_txhash', `R.runs[${i}].txHash`);
      }
      seenHashes.add(normalizedTxHash);
    } else {
      hold('row_txhash', `R.runs[${i}].txHash`);
    }

    let releaseMs = null;
    if (RELEASE_ELIGIBLE_OUTCOMES.has(raw.outcome)) {
      if (!isSafeNonNegInt(raw.releaseMs)) {
        hold('row_release', `R.runs[${i}].releaseMs`);
      }
      releaseMs = raw.releaseMs === 0 ? 0 : raw.releaseMs;
    } else if (raw.releaseMs !== null) {
      hold('row_release', `R.runs[${i}].releaseMs`);
    }

    const row = {
      index: i + 1,
      startedAt: parsedStart.canonical,
      startedAtMs: parsedStart.ms,
      dateKey: parsedStart.dateKey,
      eon: raw.eon,
      txHash: normalizedTxHash,
      outcome: raw.outcome,
      apiMatched: raw.apiMatched,
      releaseMs,
    };

    normalizedRuns.push(row);
    if (row.startedAtMs < OUTAGE_START_MS) {
      preOutageRows.push(row);
    } else if (row.startedAtMs <= OUTAGE_END_MS) {
      outageRows.push(row);
    } else {
      postRecoveryRows.push(row);
    }
  }

  const latestRun = normalizedRuns[normalizedRuns.length - 1];
  if (nowMs - latestRun.startedAtMs > MAX_CANARY_STALE_MS) {
    hold('stale_canary', 'R.runs.last');
  }

  // Recompute cohorts and verify against R
  const all = computeCohortFromRows(normalizedRuns);
  const preOutage = computeCohortFromRows(preOutageRows);
  const outage = computeCohortFromRows(outageRows);
  const postRecovery = computeCohortFromRows(postRecoveryRows);

  if (preOutage.total + outage.total + postRecovery.total !== all.total) {
    hold('cohort_mismatch', 'R.total_partition');
  }
  assertCohortMatches(R.all, all, 'all');
  assertCohortMatches(R.preOutage, preOutage, 'preOutage');
  assertCohortMatches(R.outage, outage, 'outage');
  assertCohortMatches(R.postRecovery, postRecovery, 'postRecovery');

  if (postRecovery.total === 0) {
    hold('no_post_recovery', 'R.postRecovery.total');
  }

  // Verify continuity
  let trailingPasses = 0;
  for (let i = postRecoveryRows.length - 1; i >= 0; i--) {
    if (postRecoveryRows[i].outcome === 'decrypted') {
      trailingPasses++;
    } else {
      break;
    }
  }
  const expectedAllObservedDecrypted =
    postRecovery.decrypted === postRecovery.total && postRecovery.total === trailingPasses;

  if (!isPlainObject(R.continuity)) {
    hold('schema', 'R.continuity');
  }
  const firstPostIso = parseStrictUtcIso(R.continuity.firstAt);
  const lastPostIso = parseStrictUtcIso(R.continuity.lastAt);
  if (!firstPostIso || firstPostIso.canonical !== postRecoveryRows[0].startedAt) {
    hold('continuity_mismatch', 'R.continuity.firstAt');
  }
  if (
    !lastPostIso ||
    lastPostIso.canonical !== postRecoveryRows[postRecoveryRows.length - 1].startedAt
  ) {
    hold('continuity_mismatch', 'R.continuity.lastAt');
  }
  if (R.continuity.trailingPasses !== trailingPasses) {
    hold('continuity_mismatch', 'R.continuity.trailingPasses');
  }
  if (R.continuity.allObservedDecrypted !== expectedAllObservedDecrypted) {
    hold('continuity_mismatch', 'R.continuity.allObservedDecrypted');
  }

  // Validate O.data, O.data.pulse, O.data.sla_cumulative
  if (!isPlainObject(O.data)) {
    hold('schema', 'O.data');
  }
  if (!isPlainObject(O.data.pulse)) {
    hold('schema', 'O.data.pulse');
  }
  const pulseTs = parseStrictUtcIso(O.data.pulse.timestamp);
  if (!pulseTs) {
    hold('timestamp', 'O.data.pulse.timestamp');
  }
  if (pulseTs.ms > oGen.ms || pulseTs.ms - nowMs > MAX_FUTURE_SKEW_MS) {
    hold('future_timestamp', 'O.data.pulse.timestamp');
  }
  if (nowMs - pulseTs.ms > MAX_PULSE_AGE_MS) {
    hold('stale_pulse', 'O.data.pulse.timestamp', true);
  }

  const C = O.data.sla_cumulative;
  if (!isPlainObject(C)) {
    hold('missing_cumulative', 'O.data.sla_cumulative');
  }

  const fromDate = parseUtcDateOnly(C.from_date);
  const toDate = parseUtcDateOnly(C.to_date);
  if (!fromDate || !toDate || fromDate.ms > toDate.ms) {
    hold('cumulative_dates', 'O.data.sla_cumulative.dates');
  }
  if (!isSafeNonNegInt(C.days_tracked) || C.days_tracked < 1 || C.days_tracked > 14) {
    hold('cumulative_days', 'O.data.sla_cumulative.days_tracked');
  }
  const calendarSpanDays = Math.floor((toDate.ms - fromDate.ms) / 86_400_000) + 1;
  if (C.days_tracked > calendarSpanDays || (fromDate.raw === toDate.raw && C.days_tracked !== 1)) {
    hold('cumulative_days', 'O.data.sla_cumulative.days_tracked');
  }
  if (toDate.raw !== pulseTs.dateKey) {
    hold('cumulative_dates', 'O.data.sla_cumulative.to_date');
  }

  const P = C.total_pulse_samples;
  const H = C.chiado_healthy_samples;
  const F = C.chiado_5xx_samples;
  const B = C.b2_confirmed_count;
  const I = C.b2_inconclusive_count;
  const cTotalRuns = C.total_canary_runs;
  const cDecryptedRuns = C.canary_decrypted_runs;
  const cStalledRuns = C.canary_stalled_runs;

  for (const [k, v] of [
    ['total_pulse_samples', P],
    ['chiado_healthy_samples', H],
    ['chiado_5xx_samples', F],
    ['b2_confirmed_count', B],
    ['b2_inconclusive_count', I],
    ['total_canary_runs', cTotalRuns],
    ['canary_decrypted_runs', cDecryptedRuns],
    ['canary_stalled_runs', cStalledRuns],
  ]) {
    if (!isSafeNonNegInt(v)) {
      hold('cumulative_count', `O.data.sla_cumulative.${k}`);
    }
  }

  if (P <= 0) {
    hold('cumulative_count', 'O.data.sla_cumulative.total_pulse_samples');
  }
  if (H > P) {
    hold('cumulative_count', 'O.data.sla_cumulative.chiado_healthy_samples');
  }
  if (F > P) {
    hold('cumulative_count', 'O.data.sla_cumulative.chiado_5xx_samples');
  }
  if (B + I > P) {
    hold('cumulative_count', 'O.data.sla_cumulative.b2_counts');
  }
  if (cDecryptedRuns + cStalledRuns > cTotalRuns) {
    hold('cumulative_count', 'O.data.sla_cumulative.canary_counts');
  }

  const expectedUptimePct = Number(((100 * H) / P).toFixed(2));
  if (typeof C.chiado_uptime_pct !== 'number' || !Number.isFinite(C.chiado_uptime_pct)) {
    hold('cumulative_uptime', 'O.data.sla_cumulative.chiado_uptime_pct');
  }
  if (C.chiado_uptime_pct !== expectedUptimePct) {
    hold('cumulative_uptime', 'O.data.sla_cumulative.chiado_uptime_pct');
  }

  // Cross-check O.data.canary against R's latest row
  const oCanary = O.data.canary;
  if (!isPlainObject(oCanary)) {
    hold('latest_run_mismatch', 'O.data.canary', true);
  }
  const oCanaryTs = parseStrictUtcIso(oCanary.timestamp);
  if (!oCanaryTs || oCanaryTs.canonical !== latestRun.startedAt) {
    hold('latest_run_mismatch', 'O.data.canary.timestamp', true);
  }
  let oCanaryTx = null;
  if (oCanary.tx_hash !== null) {
    if (typeof oCanary.tx_hash !== 'string' || !TX_HASH_RE.test(oCanary.tx_hash)) {
      hold('latest_run_mismatch', 'O.data.canary.tx_hash', true);
    }
    oCanaryTx = oCanary.tx_hash.toLowerCase();
  }
  if (oCanaryTx !== latestRun.txHash) {
    hold('latest_run_mismatch', 'O.data.canary.tx_hash', true);
  }
  const oCanaryOutcome = classifyOverviewCanaryOutcome(oCanary);
  if (oCanaryOutcome !== latestRun.outcome) {
    hold('latest_run_mismatch', 'O.data.canary.outcome', true);
  }
  const oCanaryApiMatched =
    oCanaryOutcome === 'decrypted' && oCanary.api_decrypt_commitment_match === true;
  if (oCanaryApiMatched !== latestRun.apiMatched) {
    hold('latest_run_mismatch', 'O.data.canary.api_decrypt_commitment_match', true);
  }
  const oCanaryReleaseMs = RELEASE_ELIGIBLE_OUTCOMES.has(oCanaryOutcome)
    ? isSafeNonNegInt(oCanary.key_release_delay_ms)
      ? oCanary.key_release_delay_ms === 0
        ? 0
        : oCanary.key_release_delay_ms
      : null
    : null;
  if (oCanaryReleaseMs !== latestRun.releaseMs) {
    hold('latest_run_mismatch', 'O.data.canary.key_release_delay_ms', true);
  }

  // Cross-check R rows inside [C.from_date, C.to_date] against C canary rollup counts
  const inWindowRows = normalizedRuns.filter(
    (r) => r.dateKey >= fromDate.raw && r.dateKey <= toDate.raw,
  );
  const winTotal = inWindowRows.length;
  const winDecrypted = inWindowRows.filter((r) => r.outcome === 'decrypted').length;
  const winStalled = inWindowRows.filter((r) => r.outcome === 'poll_decryption_key').length;

  let retainedOnly = false;
  if (!R.history.atCapacity) {
    if (
      winTotal !== cTotalRuns ||
      winDecrypted !== cDecryptedRuns ||
      winStalled !== cStalledRuns
    ) {
      hold('rollup_count_mismatch', 'O.data.sla_cumulative.canary_counts', true);
    }
  } else {
    if (
      winTotal > cTotalRuns ||
      winDecrypted > cDecryptedRuns ||
      winStalled > cStalledRuns
    ) {
      hold('rollup_count_mismatch', 'O.data.sla_cumulative.canary_counts', false);
    }
    const droppedTotal = cTotalRuns - winTotal;
    const droppedDecrypted = cDecryptedRuns - winDecrypted;
    const droppedStalled = cStalledRuns - winStalled;
    if (droppedDecrypted + droppedStalled > droppedTotal) {
      hold('rollup_count_mismatch', 'O.data.sla_cumulative.canary_counts', false);
    }
    if (droppedTotal > 0) {
      retainedOnly = true;
    }
  }

  return {
    reportGeneratedAt: rGen.canonical,
    reportGeneratedAtMs: rGen.ms,
    overviewGeneratedAt: oGen.canonical,
    overviewGeneratedAtMs: oGen.ms,
    latestRunStartedAt: latestRun.startedAt,
    latestRunStartedAtMs: latestRun.startedAtMs,
    pulseTimestamp: pulseTs.canonical,
    atCapacity: R.history.atCapacity,
    retainedOnly,
    all,
    preOutage,
    outage,
    postRecovery,
    continuity: {
      firstAt: postRecoveryRows[0].startedAt,
      lastAt: postRecoveryRows[postRecoveryRows.length - 1].startedAt,
      trailingPasses,
      allObservedDecrypted: expectedAllObservedDecrypted,
    },
    cumulative: {
      fromDate,
      toDate,
      daysTracked: C.days_tracked,
      totalPulseSamples: P,
      chiadoHealthySamples: H,
      chiado5xxSamples: F,
      chiadoUptimePct: expectedUptimePct,
      b2ConfirmedCount: B,
      b2InconclusiveCount: I,
      totalCanaryRuns: cTotalRuns,
      canaryDecryptedRuns: cDecryptedRuns,
      canaryStalledRuns: cStalledRuns,
    },
    runs: normalizedRuns,
    preOutageRows,
    outageRows,
    postRecoveryRows,
  };
}

function formatMs(value) {
  if (Number.isInteger(value)) {
    return value.toLocaleString('en-US');
  }
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

function formatDateRangeUtc(fromDate, toDate) {
  const fromMonth = MONTH_NAMES[fromDate.month - 1];
  const toMonth = MONTH_NAMES[toDate.month - 1];
  if (fromDate.year === toDate.year && fromDate.month === toDate.month) {
    if (fromDate.day === toDate.day) {
      return `${fromMonth} ${fromDate.day} UTC`;
    }
    return `${fromMonth} ${fromDate.day}–${toDate.day} UTC`;
  }
  if (fromDate.year === toDate.year) {
    return `${fromMonth} ${fromDate.day}–${toMonth} ${toDate.day} UTC`;
  }
  return `${fromMonth} ${fromDate.day}, ${fromDate.year}–${toMonth} ${toDate.day}, ${toDate.year} UTC`;
}

function formatRunItem(row) {
  let label;
  if (row.outcome === 'decrypted') {
    label = row.apiMatched
      ? `${row.index}·${row.releaseMs}`
      : `${row.index}·${row.releaseMs}·no-api`;
  } else if (row.outcome === 'poll_decryption_key') {
    label = `${row.index}·poll`;
  } else if (row.releaseMs !== null) {
    label = `${row.index}·${row.outcome}·${row.releaseMs}`;
  } else {
    label = `${row.index}·${row.outcome}`;
  }

  if (row.txHash === null) {
    return `${label}·no tx`;
  }
  return `[${label}](${EXPLORER_TX_BASE}${row.txHash})`;
}

function describeFailureStages(rows) {
  const counts = new Map();
  for (const row of rows) {
    if (row.outcome !== 'decrypted') {
      counts.set(row.outcome, (counts.get(row.outcome) ?? 0) + 1);
    }
  }
  const parts = [];
  for (const [stage, count] of counts.entries()) {
    parts.push(`${count} ${stage}`);
  }
  return parts.join(', ');
}

export function renderMarkdown(summary) {
  const { all, preOutage, outage, postRecovery, cumulative } = summary;

  // Paragraph 1: Live feed links
  const p1 =
    `[Live Chiado report](${R2_EVIDENCE_URL}) · ` +
    `[Probe counts](${OVERVIEW_URL}) · ` +
    `[Rolling records](${SLA_EXPORT_URL})`;

  // Paragraph 2: Timestamps
  const p2 =
    `Report at ${summary.reportGeneratedAt}. ` +
    `Overview at ${summary.overviewGeneratedAt}. ` +
    `Latest run started ${summary.latestRunStartedAt}. ` +
    `Both feeds roll forward.`;

  // Paragraph 3: Cohort counts and release timing
  const p3Parts = [];
  if (summary.retainedOnly) {
    p3Parts.push(
      `${all.decrypted}/${all.total} retained runs decrypted (retained only; ${cumulative.totalCanaryRuns} cumulative runs in the ${cumulative.fromDate.raw} to ${cumulative.toDate.raw} rollup).`,
    );
  } else {
    p3Parts.push(`${all.decrypted}/${all.total} retained runs decrypted.`);
  }

  if (preOutage.total > 0) {
    const preExtra =
      preOutage.decrypted < preOutage.total
        ? ` (${describeFailureStages(summary.preOutageRows)})`
        : '';
    p3Parts.push(
      `Before the outage window, ${preOutage.decrypted}/${preOutage.total} decrypted locally${preExtra}.`,
    );
  }

  if (outage.total > 0) {
    if (outage.pollStalls === outage.total) {
      p3Parts.push(`During the outage window, ${outage.pollStalls}/${outage.total} stopped at key polling.`);
    } else {
      const outageExtra =
        outage.decrypted < outage.total
          ? ` (${describeFailureStages(summary.outageRows)})`
          : '';
      p3Parts.push(
        `During the outage window, ${outage.decrypted}/${outage.total} decrypted locally${outageExtra}.`,
      );
    }
  }

  const apiMatchWord = postRecovery.apiMatched === 1 ? 'match' : 'matches';
  p3Parts.push(
    `After the December 11 23:00 UTC cutoff, ${postRecovery.decrypted}/${postRecovery.total} decrypted locally, with ${postRecovery.apiMatched} API ${apiMatchWord}.`,
  );

  if (postRecovery.decrypted < postRecovery.total) {
    p3Parts.push(
      `Non-decrypted post-recovery outcomes: ${describeFailureStages(summary.postRecoveryRows)}.`,
    );
  }

  if (postRecovery.release.n === 0) {
    p3Parts.push(
      `Key release wait after that cutoff was not observed (0/${postRecovery.total} timed releases).`,
    );
  } else {
    const relWord = postRecovery.release.n === 1 ? 'release' : 'releases';
    p3Parts.push(
      `Across ${postRecovery.release.n} observed ${relWord} after that cutoff, ` +
        `the median wait was ${formatMs(postRecovery.release.medianMs)} ms, ` +
        `the longest ${formatMs(postRecovery.release.maxMs)} ms and ` +
        `${postRecovery.release.atOrAbove30s}/${postRecovery.release.n} reached 30 seconds.`,
    );
  }
  const p3 = p3Parts.join(' ');

  // Paragraph 4: Overview cumulative probes
  const dateRange = formatDateRangeUtc(cumulative.fromDate, cumulative.toDate);
  const pulseTimeOnly = summary.pulseTimestamp.slice(11, -1);
  const sampleWord = cumulative.chiado5xxSamples === 1 ? 'sample' : 'samples';
  const respWord = cumulative.b2ConfirmedCount === 1 ? 'response' : 'responses';
  const incWord = cumulative.b2InconclusiveCount === 1 ? 'result' : 'results';
  const p4 =
    `${dateRange} through ${pulseTimeOnly} UTC. ` +
    `Encryption-data checks passed ${cumulative.chiadoHealthySamples}/${cumulative.totalPulseSamples} (${cumulative.chiadoUptimePct.toFixed(2)}%). ` +
    `${cumulative.chiado5xxSamples} ${sampleWord} included a Chiado 5xx and may overlap. ` +
    `Invalid-trigger probes found ${cumulative.b2ConfirmedCount} multi-JSON 400 ${respWord} and ${cumulative.b2InconclusiveCount} inconclusive ${incWord}.`;

  // Run list paragraphs
  const paragraphs = [p1, p2, p3, p4];

  if (summary.preOutageRows.length > 0) {
    paragraphs.push(
      `Pre-outage, run and outcome — ${summary.preOutageRows.map(formatRunItem).join(' ')}`,
    );
  }
  if (summary.outageRows.length > 0) {
    paragraphs.push(
      `Outage window, run and outcome — ${summary.outageRows.map(formatRunItem).join(' ')}`,
    );
  }
  if (summary.postRecoveryRows.length > 0) {
    const allPostCleanDecrypted = summary.postRecoveryRows.every(
      (r) => r.outcome === 'decrypted' && r.apiMatched,
    );
    const postHeading = allPostCleanDecrypted
      ? 'Post-recovery, run and wait in ms — '
      : 'Post-recovery, run and outcome — ';
    paragraphs.push(postHeading + summary.postRecoveryRows.map(formatRunItem).join(' '));
  }

  return paragraphs.join('\n\n');
}

function normalizeNewlines(text) {
  return text.replace(/\r\n/g, '\n');
}

export function countSeedGovWords(markdownText) {
  let text = normalizeNewlines(markdownText);
  // Remove HTML marker comments
  text = text.replace(/<!--[\s\S]*?-->/g, ' ');
  // Remove section 8 (concise compensation and conflict disclosure excluded per #1051)
  text = text.replace(
    /### 8\. Compensation and conflict disclosure[\s\S]*?(?=### 9\. Requested award rationale|$)/,
    ' ',
  );
  // Remove section headings (excluded per #1051)
  text = text.replace(/^###\s+.*$/gm, ' ');
  // Replace markdown links [label](url) with label only (URLs/tx hashes excluded, label prose counted)
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label) => {
    // Pure compact run-tx links like "1·poll" or "7·6287" count as evidence link tokens
    if (/^\d+·/.test(label)) return ' ';
    return label;
  });
  // Exclude payment address and bare 0x tx hashes
  text = text.replace(/`?0x[0-9a-fA-F]{40,64}`?/g, ' ');
  // Count remaining whitespace-separated tokens
  const tokens = text
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0 && !/^[·—-]+$/.test(t));
  return tokens.length;
}

export function validateDraftDocument(markdownText, summary, nowMs) {
  if (typeof markdownText !== 'string' || markdownText.trim().length === 0) {
    hold('draft_invalid', 'empty');
  }
  const normalized = normalizeNewlines(markdownText);

  // 1. Check markers (exactly 1 BEGIN, 1 END, valid order)
  const beginMatches = [...normalized.matchAll(/<!--\s*R2:BEGIN\s*-->/g)];
  const endMatches = [...normalized.matchAll(/<!--\s*R2:END\s*-->/g)];
  if (beginMatches.length !== 1 || endMatches.length !== 1) {
    hold('draft_markers', 'count');
  }
  const beginStart = beginMatches[0].index;
  const beginEnd = beginStart + beginMatches[0][0].length;
  const endStart = endMatches[0].index;
  const endEnd = endStart + endMatches[0][0].length;
  if (endStart <= beginEnd) {
    hold('draft_markers', 'order');
  }

  const blockText = normalized.slice(beginEnd, endStart).trim();
  const outsideText = normalized.slice(0, beginStart) + '\n' + normalized.slice(endEnd);

  // 2. Reject any unreplaced template tokens anywhere
  if (/\{\{[^}]+\}\}/.test(normalized)) {
    hold('draft_placeholder', 'unreplaced_token');
  }

  // 3. Reject stale or variable telemetry expressions outside markers (strip URLs first)
  const outsideProse = outsideText.replace(/https?:\/\/[^\s)>]+/g, ' ');
  for (const pat of STALE_OUTSIDE_PATTERNS) {
    if (pat.test(outsideProse)) {
      hold('draft_stale_text', 'outside_markers');
    }
  }

  // 4. Verify all 10 official headings match the exact list & order (no duplicates or extra headings)
  const headingLines = [];
  let offset = 0;
  for (const line of normalized.split('\n')) {
    const trimmed = line.trim();
    if (/^#{1,6}\s+/.test(trimmed)) {
      headingLines.push({ heading: trimmed, idx: offset });
    }
    offset += line.length + 1;
  }
  if (
    headingLines.length !== OFFICIAL_HEADINGS.length ||
    headingLines.some((h, i) => h.heading !== OFFICIAL_HEADINGS[i])
  ) {
    const bad = headingLines.find((h, i) => h.heading !== OFFICIAL_HEADINGS[i]);
    hold('draft_headings', bad ? bad.heading : 'count_mismatch');
  }
  const headingPositions = headingLines;

  const getSection = (num) => {
    const start = headingPositions[num - 1].idx + OFFICIAL_HEADINGS[num - 1].length;
    const end = num < OFFICIAL_HEADINGS.length ? headingPositions[num].idx : normalized.length;
    return normalized.slice(start, end).trim();
  };

  // 5. Summary sentence count (3-5 sentences)
  const summarySection = getSection(3);
  const sentences = summarySection
    .replace(/\b\d+\.\d+\b/g, 'NUM')
    .split(/[.!?]+(?:\s+|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (sentences.length < 3 || sentences.length > 5) {
    hold('draft_summary_sentences', `count:${sentences.length}`);
  }

  // 6. Payment addresses in §2 and §10 match expected address (extract full hex/word tokens, reject suffixes/prefixes)
  const sec2 = getSection(2);
  const sec9 = getSection(9);
  const sec10 = getSection(10);
  const addrTokenRe = /[0-9a-zA-Z]*0x[0-9a-zA-Z]+/g;
  const addr2 = sec2.match(addrTokenRe) ?? [];
  const addr10 = sec10.match(addrTokenRe) ?? [];
  if (
    addr2.length !== 1 ||
    addr10.length !== 1 ||
    addr2[0] !== EXPECTED_PAYMENT_ADDRESS ||
    addr10[0] !== EXPECTED_PAYMENT_ADDRESS
  ) {
    hold('draft_address', 'mismatch');
  }

  // 7. Award amount in §2 matches §9 breakdown sum and §9 stated total
  const sec2Usd = [...sec2.matchAll(/USD\s+([\d,]+)/g)].map((m) =>
    Number(m[1].replace(/,/g, '')),
  );
  const sec9Usd = [...sec9.matchAll(/USD\s+([\d,]+)/g)].map((m) =>
    Number(m[1].replace(/,/g, '')),
  );
  if (sec2Usd.length !== 1 || sec9Usd.length < 2) {
    hold('draft_award', 'missing_amount');
  }
  const requestedAmount = sec2Usd[0];
  const statedTotalInSec9 = sec9Usd[sec9Usd.length - 1];
  const breakdownSum = sec9Usd.slice(0, -1).reduce((acc, v) => acc + v, 0);
  if (requestedAmount !== statedTotalInSec9 || breakdownSum !== requestedAmount) {
    hold('draft_award', 'sum_mismatch');
  }

  // 8. Word count limit (<= 600 per SEEDGov #1051)
  const wordCount = countSeedGovWords(normalized);
  if (wordCount > 600) {
    hold('draft_word_limit', `words:${wordCount}`);
  }

  // 9. Verify block timestamps & age (<= 5 min, not future relative to nowMs or fresh feeds)
  const tsMatch = /^Report at ([^\s]+)\. Overview at ([^\s]+)\./m.exec(blockText);
  if (!tsMatch) {
    hold('draft_block_timestamps', 'missing');
  }
  const blockR = parseStrictUtcIso(tsMatch[1]);
  const blockO = parseStrictUtcIso(tsMatch[2]);
  if (!blockR || !blockO) {
    hold('draft_block_timestamps', 'invalid');
  }
  if (
    blockR.ms > nowMs ||
    blockO.ms > nowMs ||
    blockR.ms > summary.reportGeneratedAtMs ||
    blockO.ms > summary.overviewGeneratedAtMs
  ) {
    hold('draft_block_future', 'timestamps');
  }
  if (
    nowMs - blockR.ms > MAX_CHECK_BLOCK_AGE_MS ||
    nowMs - blockO.ms > MAX_CHECK_BLOCK_AGE_MS
  ) {
    hold('draft_block_stale', 'age_gt_5m');
  }

  // 10. Re-render fresh summary pinning ONLY reportGeneratedAt & overviewGeneratedAt to draft block's valid timestamps
  const pinnedSummary = {
    ...summary,
    reportGeneratedAt: blockR.canonical,
    overviewGeneratedAt: blockO.canonical,
  };
  const expectedBlock = normalizeNewlines(renderMarkdown(pinnedSummary)).trim();
  if (blockText !== expectedBlock) {
    hold('draft_mismatch', 'snapshot_block');
  }

  return {
    wordCount,
    requestedAmount,
    blockReportGeneratedAt: blockR.canonical,
    blockOverviewGeneratedAt: blockO.canonical,
  };
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchAndValidateWithRetry({
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  sleepImpl = defaultSleep,
} = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { R, O, fetchedAtMs } = await fetchPair(fetchImpl, now);
    try {
      return validateAndSummarize(R, O, fetchedAtMs);
    } catch (err) {
      if (
        attempt === 0 &&
        err instanceof HoldError &&
        (err.retryable || RETRYABLE_CATEGORIES.has(err.category))
      ) {
        await sleepImpl(RETRY_DELAY_MS);
        continue;
      }
      throw err;
    }
  }
  hold('retry_exhausted', 'pair');
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const now = deps.now ?? (() => Date.now());
  const sleepImpl = deps.sleepImpl ?? defaultSleep;
  const draftPath = deps.draftPath ?? DEFAULT_DRAFT_PATH;
  const readFileImpl = deps.readFileImpl ?? ((p) => readFile(p, 'utf8'));

  const isCheck = argv.length === 1 && argv[0] === '--check';
  const isDefault = argv.length === 0;
  if (!isCheck && !isDefault) {
    return {
      exitCode: 1,
      stdout: '',
      stderr: 'HOLD cli_args unsupported_arguments\n',
    };
  }

  try {
    const summary = await fetchAndValidateWithRetry({ fetchImpl, now, sleepImpl });
    if (isCheck) {
      const draftContent = await readFileImpl(draftPath);
      const nowMs = typeof now === 'function' ? now() : Number(now);
      validateDraftDocument(draftContent, summary, nowMs);
      return { exitCode: 0, stdout: '', stderr: '' };
    }
    const rendered = renderMarkdown(summary);
    return { exitCode: 0, stdout: `${rendered}\n`, stderr: '' };
  } catch (err) {
    const msg =
      err instanceof HoldError
        ? err.message
        : `HOLD unexpected ${err && typeof err === 'object' && err.code ? String(err.code) : 'runtime_error'}`;
    return {
      exitCode: 1,
      stdout: '',
      stderr: `${msg}\n`,
    };
  }
}

const isDirectEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  const result = await main(process.argv.slice(2));
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exitCode = result.exitCode;
}
