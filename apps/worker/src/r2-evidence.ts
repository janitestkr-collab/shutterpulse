import {
  CHIADO_BOOTNODE_OUTAGE_WINDOW,
  SHUTTER_MAINNET_REVEAL_BENCHMARK,
  SHUTTER_REVEAL_DELAY_THRESHOLD_MS,
  isWithinChiadoBootnodeOutageWindow,
} from '@shutterpulse/shared';
import { MAX_CANARY_HISTORY } from './kv-store.js';

export const R2_EVIDENCE_SCHEMA_VERSION = 'shutterpulse-r2-evidence-v1' as const;

export type R2HistoryState = 'missing' | 'empty' | 'no_eligible' | 'partial' | 'observed';

export type R2Outcome =
  | 'decrypted'
  | 'register_identity'
  | 'get_data'
  | 'encrypt'
  | 'poll_decryption_key'
  | 'decrypt'
  | 'verify_plaintext'
  | 'unknown';

export type R2ComparisonState = 'no_post_runs' | 'no_timed_releases' | 'partial' | 'observed';

export interface R2EvidenceRow {
  startedAt: string;
  eon: number | null;
  txHash: string | null;
  outcome: R2Outcome;
  apiMatched: boolean;
  releaseMs: number | null;
}

export interface R2ReleaseStats {
  n: number;
  untimed: number;
  p50Ms: number | null;
  p90Ms: number | null;
  p99Ms: number | null;
  medianMs: number | null;
  maxMs: number | null;
  atOrAbove30s: number;
}

export interface R2CohortSummary {
  total: number;
  decrypted: number;
  apiMatched: number;
  preKeyFailures: number;
  pollStalls: number;
  postKeyFailures: number;
  unknown: number;
  passRatePct: number | null;
  release: R2ReleaseStats;
}

export interface R2EvidenceReport {
  schemaVersion: typeof R2_EVIDENCE_SCHEMA_VERSION;
  service: 'shutterpulse';
  network: 'chiado';
  generatedAt: string;
  history: {
    scope: 'retained-canaries';
    capacity: typeof MAX_CANARY_HISTORY;
    rowsRead: number;
    duplicateRows: number;
    excludedRows: number;
    atCapacity: boolean;
    state: R2HistoryState;
  };
  outageWindow: {
    startInclusive: typeof CHIADO_BOOTNODE_OUTAGE_WINDOW.startIso;
    endInclusive: typeof CHIADO_BOOTNODE_OUTAGE_WINDOW.endIso;
  };
  noticeAtMs: typeof SHUTTER_REVEAL_DELAY_THRESHOLD_MS;
  percentileMethod: 'nearest-rank';
  all: R2CohortSummary;
  preOutage: R2CohortSummary;
  outage: R2CohortSummary;
  postRecovery: R2CohortSummary;
  continuity: {
    scope: 'observed-post-recovery-only';
    firstAt: string | null;
    lastAt: string | null;
    trailingPasses: number;
    allObservedDecrypted: boolean | null;
  };
  benchmark: {
    network: 'gnosis-mainnet';
    windowHours: typeof SHUTTER_MAINNET_REVEAL_BENCHMARK.windowHours;
    rounds: 1437;
    pollIntervalMs: 2000;
    medianMs: typeof SHUTTER_MAINNET_REVEAL_BENCHMARK.medianMs;
    maxMs: typeof SHUTTER_MAINNET_REVEAL_BENCHMARK.maxMs;
    issueP50Ms: 6370;
    issueUrl: typeof SHUTTER_MAINNET_REVEAL_BENCHMARK.issueUrl;
    forumReplyUrl: `${typeof SHUTTER_MAINNET_REVEAL_BENCHMARK.forumUrl}/2`;
  };
  comparison: {
    basis: 'postRecovery.release';
    state: R2ComparisonState;
    n: number;
    medianDeltaMs: number | null;
    maxDeltaMs: number | null;
  };
  runs: R2EvidenceRow[];
}

const STRICT_ISO_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/;
const CANONICAL_UTC_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;

const KNOWN_FAILED_STAGES = new Set<R2Outcome>([
  'register_identity',
  'get_data',
  'encrypt',
  'poll_decryption_key',
  'decrypt',
  'verify_plaintext',
]);

const PRE_KEY_FAILURES = new Set<R2Outcome>(['register_identity', 'get_data', 'encrypt']);
const POST_KEY_FAILURES = new Set<R2Outcome>(['decrypt', 'verify_plaintext']);
const RELEASE_ELIGIBLE_OUTCOMES = new Set<R2Outcome>(['decrypted', 'decrypt', 'verify_plaintext']);

interface ProjectedCandidate {
  runId: string;
  tsMs: number;
  row: R2EvidenceRow;
}

function parseStrictIsoTimestamp(value: unknown): { tsMs: number; startedAt: string } | null {
  if (typeof value !== 'string') return null;
  const match = STRICT_ISO_RE.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const fracStr = match[7];
  const ms = fracStr ? Number(fracStr.padEnd(3, '0')) : 0;

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) return null;

  const localUtc = new Date(0);
  localUtc.setUTCFullYear(year, month - 1, day);
  localUtc.setUTCHours(hour, minute, second, ms);
  if (
    localUtc.getUTCFullYear() !== year ||
    localUtc.getUTCMonth() !== month - 1 ||
    localUtc.getUTCDate() !== day ||
    localUtc.getUTCHours() !== hour ||
    localUtc.getUTCMinutes() !== minute ||
    localUtc.getUTCSeconds() !== second ||
    localUtc.getUTCMilliseconds() !== ms
  ) {
    return null;
  }

  let offsetMs = 0;
  if (match[8] !== 'Z') {
    const sign = match[9] === '+' ? 1 : -1;
    const tzHours = Number(match[10]);
    const tzMinutes = Number(match[11]);
    if (tzMinutes > 59) return null;
    const totalOffsetMinutes = tzHours * 60 + tzMinutes;
    if (totalOffsetMinutes > 14 * 60) return null;
    offsetMs = sign * totalOffsetMinutes * 60_000;
  }

  const tsMs = localUtc.getTime() - offsetMs;
  if (!Number.isFinite(tsMs)) return null;

  const startedAt = new Date(tsMs).toISOString();
  if (!CANONICAL_UTC_ISO_RE.test(startedAt)) return null;
  return { tsMs, startedAt };
}

function safeNonNegIntOrNull(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return null;
  return value === 0 ? 0 : value;
}

function classifyOutcome(raw: Record<string, unknown>): R2Outcome {
  if (raw.pass === true && raw.failed_stage === null && raw.plaintext_match === true) {
    return 'decrypted';
  }
  if (
    raw.pass === false &&
    raw.plaintext_match !== true &&
    typeof raw.failed_stage === 'string' &&
    KNOWN_FAILED_STAGES.has(raw.failed_stage as R2Outcome)
  ) {
    return raw.failed_stage as R2Outcome;
  }
  return 'unknown';
}

function rowsEqual(a: R2EvidenceRow, b: R2EvidenceRow): boolean {
  return (
    a.startedAt === b.startedAt &&
    a.eon === b.eon &&
    a.txHash === b.txHash &&
    a.outcome === b.outcome &&
    a.apiMatched === b.apiMatched &&
    a.releaseMs === b.releaseMs
  );
}

function buildCohort(rows: readonly R2EvidenceRow[]): R2CohortSummary {
  let decrypted = 0;
  let apiMatched = 0;
  let preKeyFailures = 0;
  let pollStalls = 0;
  let postKeyFailures = 0;
  let unknown = 0;
  const times: number[] = [];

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

  let release: R2ReleaseStats;
  if (n === 0) {
    release = {
      n: 0,
      untimed,
      p50Ms: null,
      p90Ms: null,
      p99Ms: null,
      medianMs: null,
      maxMs: null,
      atOrAbove30s: 0,
    };
  } else {
    const p50Ms = times[Math.ceil((50 * n) / 100) - 1]!;
    const p90Ms = times[Math.ceil((90 * n) / 100) - 1]!;
    const p99Ms = times[Math.ceil((99 * n) / 100) - 1]!;
    const lo = times[Math.floor((n - 1) / 2)]!;
    const hi = times[Math.floor(n / 2)]!;
    const medianMs = lo + (hi - lo) / 2;
    const maxMs = times[n - 1]!;
    let atOrAbove30s = 0;
    for (const v of times) {
      if (v >= SHUTTER_REVEAL_DELAY_THRESHOLD_MS) atOrAbove30s++;
    }
    release = {
      n,
      untimed,
      p50Ms,
      p90Ms,
      p99Ms,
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

export function buildR2EvidenceReport(
  rawHistory: readonly unknown[] | null,
  nowMs: number,
): R2EvidenceReport {
  const generatedAt = new Date(nowMs).toISOString();
  const rowsRead = rawHistory === null ? 0 : rawHistory.length;

  let duplicateRows = 0;
  let excludedRows = 0;
  const byRunId = new Map<string, ProjectedCandidate[]>();

  if (rawHistory !== null) {
    for (const item of rawHistory) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        excludedRows++;
        continue;
      }
      const raw = item as Record<string, unknown>;
      if (raw.network !== 'chiado') {
        excludedRows++;
        continue;
      }
      if (typeof raw.run_id !== 'string') {
        excludedRows++;
        continue;
      }
      const runId = raw.run_id.trim();
      if (runId.length === 0) {
        excludedRows++;
        continue;
      }
      const parsedTime = parseStrictIsoTimestamp(raw.timestamp);
      if (!parsedTime || parsedTime.tsMs > nowMs) {
        excludedRows++;
        continue;
      }

      const outcome = classifyOutcome(raw);
      const apiMatched = outcome === 'decrypted' && raw.api_decrypt_commitment_match === true;
      const releaseMs = RELEASE_ELIGIBLE_OUTCOMES.has(outcome)
        ? safeNonNegIntOrNull(raw.key_release_delay_ms)
        : null;
      const eon = safeNonNegIntOrNull(raw.eon);
      const txHash =
        typeof raw.tx_hash === 'string' && TX_HASH_RE.test(raw.tx_hash)
          ? raw.tx_hash.toLowerCase()
          : null;

      const candidate: ProjectedCandidate = {
        runId,
        tsMs: parsedTime.tsMs,
        row: {
          startedAt: parsedTime.startedAt,
          eon,
          txHash,
          outcome,
          apiMatched,
          releaseMs,
        },
      };

      const group = byRunId.get(runId);
      if (group) {
        group.push(candidate);
      } else {
        byRunId.set(runId, [candidate]);
      }
    }
  }

  const kept: ProjectedCandidate[] = [];
  for (const group of byRunId.values()) {
    if (group.length === 1) {
      kept.push(group[0]!);
      continue;
    }
    const first = group[0]!;
    let allSame = true;
    for (let i = 1; i < group.length; i++) {
      if (!rowsEqual(first.row, group[i]!.row)) {
        allSame = false;
        break;
      }
    }
    if (allSame) {
      kept.push(first);
      duplicateRows += group.length - 1;
    } else {
      excludedRows += group.length;
    }
  }

  kept.sort((a, b) => {
    if (a.tsMs !== b.tsMs) return a.tsMs - b.tsMs;
    if (a.runId < b.runId) return -1;
    if (a.runId > b.runId) return 1;
    return 0;
  });

  const runs: R2EvidenceRow[] = [];
  const preOutageRows: R2EvidenceRow[] = [];
  const outageRows: R2EvidenceRow[] = [];
  const postRecoveryRows: R2EvidenceRow[] = [];

  for (const item of kept) {
    runs.push(item.row);
    if (isWithinChiadoBootnodeOutageWindow(item.tsMs)) {
      outageRows.push(item.row);
    } else if (item.tsMs < CHIADO_BOOTNODE_OUTAGE_WINDOW.startMs) {
      preOutageRows.push(item.row);
    } else {
      postRecoveryRows.push(item.row);
    }
  }

  const all = buildCohort(runs);
  const preOutage = buildCohort(preOutageRows);
  const outage = buildCohort(outageRows);
  const postRecovery = buildCohort(postRecoveryRows);

  let historyState: R2HistoryState;
  if (rawHistory === null) {
    historyState = 'missing';
  } else if (rawHistory.length === 0) {
    historyState = 'empty';
  } else if (runs.length === 0) {
    historyState = 'no_eligible';
  } else if (excludedRows + all.unknown + all.release.untimed > 0) {
    historyState = 'partial';
  } else {
    historyState = 'observed';
  }

  let trailingPasses = 0;
  for (let i = postRecoveryRows.length - 1; i >= 0; i--) {
    if (postRecoveryRows[i]!.outcome === 'decrypted') {
      trailingPasses++;
    } else {
      break;
    }
  }

  const postKnownFailures =
    postRecovery.preKeyFailures + postRecovery.pollStalls + postRecovery.postKeyFailures;
  let allObservedDecrypted: boolean | null;
  if (postRecovery.total === 0) {
    allObservedDecrypted = null;
  } else if (postKnownFailures > 0) {
    allObservedDecrypted = false;
  } else if (postRecovery.unknown > 0 || excludedRows > 0) {
    allObservedDecrypted = null;
  } else {
    allObservedDecrypted =
      postRecovery.decrypted === postRecovery.total && postRecovery.total === trailingPasses;
  }

  const benchmark = {
    network: 'gnosis-mainnet' as const,
    windowHours: SHUTTER_MAINNET_REVEAL_BENCHMARK.windowHours,
    rounds: 1437 as const,
    pollIntervalMs: 2000 as const,
    medianMs: SHUTTER_MAINNET_REVEAL_BENCHMARK.medianMs,
    maxMs: SHUTTER_MAINNET_REVEAL_BENCHMARK.maxMs,
    issueP50Ms: 6370 as const,
    issueUrl: SHUTTER_MAINNET_REVEAL_BENCHMARK.issueUrl,
    forumReplyUrl: `${SHUTTER_MAINNET_REVEAL_BENCHMARK.forumUrl}/2` as const,
  };

  let comparison: R2EvidenceReport['comparison'];
  if (postRecovery.total === 0) {
    comparison = {
      basis: 'postRecovery.release',
      state: 'no_post_runs',
      n: 0,
      medianDeltaMs: null,
      maxDeltaMs: null,
    };
  } else if (postRecovery.release.n === 0) {
    comparison = {
      basis: 'postRecovery.release',
      state: 'no_timed_releases',
      n: 0,
      medianDeltaMs: null,
      maxDeltaMs: null,
    };
  } else {
    const rawMedianDelta = postRecovery.release.medianMs! - benchmark.medianMs;
    const rawMaxDelta = postRecovery.release.maxMs! - benchmark.maxMs;
    comparison = {
      basis: 'postRecovery.release',
      state: historyState === 'partial' ? 'partial' : 'observed',
      n: postRecovery.release.n,
      medianDeltaMs: rawMedianDelta === 0 ? 0 : rawMedianDelta,
      maxDeltaMs: rawMaxDelta === 0 ? 0 : rawMaxDelta,
    };
  }

  return {
    schemaVersion: R2_EVIDENCE_SCHEMA_VERSION,
    service: 'shutterpulse',
    network: 'chiado',
    generatedAt,
    history: {
      scope: 'retained-canaries',
      capacity: MAX_CANARY_HISTORY,
      rowsRead,
      duplicateRows,
      excludedRows,
      atCapacity: rowsRead === MAX_CANARY_HISTORY,
      state: historyState,
    },
    outageWindow: {
      startInclusive: CHIADO_BOOTNODE_OUTAGE_WINDOW.startIso,
      endInclusive: CHIADO_BOOTNODE_OUTAGE_WINDOW.endIso,
    },
    noticeAtMs: SHUTTER_REVEAL_DELAY_THRESHOLD_MS,
    percentileMethod: 'nearest-rank',
    all,
    preOutage,
    outage,
    postRecovery,
    continuity: {
      scope: 'observed-post-recovery-only',
      firstAt: postRecoveryRows[0]?.startedAt ?? null,
      lastAt: postRecoveryRows[postRecoveryRows.length - 1]?.startedAt ?? null,
      trailingPasses,
      allObservedDecrypted,
    },
    benchmark,
    comparison,
    runs,
  };
}
