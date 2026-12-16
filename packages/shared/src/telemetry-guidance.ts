import type { CanaryRunRecord } from './types.js';

/**
 * Shutter core recommended reveal-delay UX threshold (Forum #1093 + shutter-api#128).
 * Based on the 26h Gnosis Mainnet benchmark (median 6.4s, max 14.8s):
 * apps should distinguish normal 4-15s keyper release from >=30s delayed key release
 * and show a user-facing delay notice once elapsed time past unlock reaches 30,000 ms.
 */
export const SHUTTER_REVEAL_DELAY_THRESHOLD_MS = 30_000;
export const SHUTTER_NORMAL_RELEASE_MIN_MS = 4_000;
export const SHUTTER_NORMAL_RELEASE_MAX_MS = 15_000;

export const SHUTTER_MAINNET_REVEAL_BENCHMARK = {
  windowHours: 26,
  medianMs: 6_400,
  maxMs: 14_800,
  recommendedDelayNoticeMs: SHUTTER_REVEAL_DELAY_THRESHOLD_MS,
  forumRef: 'Forum #1093',
  forumUrl: 'https://shutternetwork.discourse.group/t/1093',
  issueRef: 'shutter-api#128',
  issueUrl: 'https://github.com/shutter-network/shutter-api/issues/128',
} as const;

/**
 * Confirmed Chiado P2P bootnode outage window (Forum #1093).
 * Chiado `poll_decryption_key` stalls between 2026-12-07T00:00:00Z and
 * 2026-12-11T23:00:00Z (inclusive) are attributed to this confirmed outage.
 */
export const CHIADO_BOOTNODE_OUTAGE_WINDOW = {
  id: 'chiado-p2p-bootnode-outage-2026-12',
  label: 'Dec 7-11 Chiado P2P Bootnode Outage',
  shortLabel: 'Dec 7-11 Bootnode Outage',
  startIso: '2026-12-07T00:00:00Z',
  endIso: '2026-12-11T23:00:00Z',
  startMs: Date.parse('2026-12-07T00:00:00Z'),
  endMs: Date.parse('2026-12-11T23:00:00Z'),
  forumRef: 'Forum #1093',
  forumUrl: 'https://shutternetwork.discourse.group/t/1093',
} as const;

export type RevealDelayState = 'pre-unlock' | 'normal' | 'elevated' | 'delayed' | 'unknown';

export interface RevealDelayClassification {
  state: RevealDelayState;
  elapsedMs: number | null;
  thresholdMs: number;
  exceedsThreshold: boolean;
  shouldShowDelayNotice: boolean;
  tone: 'ok' | 'warn' | 'neutral';
  label: string;
  guidance: string;
}

export function classifyRevealDelay(
  elapsedAfterUnlockMs: number | null | undefined,
  options: { keyReleased?: boolean } = {},
): RevealDelayClassification {
  const keyReleased = Boolean(options.keyReleased);
  if (elapsedAfterUnlockMs == null || !Number.isFinite(elapsedAfterUnlockMs)) {
    return {
      state: 'unknown',
      elapsedMs: null,
      thresholdMs: SHUTTER_REVEAL_DELAY_THRESHOLD_MS,
      exceedsThreshold: false,
      shouldShowDelayNotice: false,
      tone: 'neutral',
      label: 'Awaiting timing',
      guidance: 'Show a delay notice once key release reaches 30s past decryptionTimestamp.',
    };
  }

  if (elapsedAfterUnlockMs < 0) {
    return {
      state: 'pre-unlock',
      elapsedMs: elapsedAfterUnlockMs,
      thresholdMs: SHUTTER_REVEAL_DELAY_THRESHOLD_MS,
      exceedsThreshold: false,
      shouldShowDelayNotice: false,
      tone: 'neutral',
      label: 'Time-locked',
      guidance: 'Ciphertext remains sealed until decryptionTimestamp; normal release follows in 4-15s.',
    };
  }

  if (elapsedAfterUnlockMs >= SHUTTER_REVEAL_DELAY_THRESHOLD_MS) {
    return {
      state: 'delayed',
      elapsedMs: elapsedAfterUnlockMs,
      thresholdMs: SHUTTER_REVEAL_DELAY_THRESHOLD_MS,
      exceedsThreshold: true,
      shouldShowDelayNotice: true,
      tone: 'warn',
      label: keyReleased ? 'Delayed release (30s+)' : 'Delayed key release (30s+)',
      guidance: keyReleased
        ? 'Key arrived at or past the 30s Shutter core UX threshold (Forum #1093); surface delay telemetry in app logs.'
        : 'Reached 30s Shutter core threshold (Forum #1093 / shutter-api#128): show a non-fatal delay notice and keep polling.',
    };
  }

  if (elapsedAfterUnlockMs > SHUTTER_NORMAL_RELEASE_MAX_MS) {
    return {
      state: 'elevated',
      elapsedMs: elapsedAfterUnlockMs,
      thresholdMs: SHUTTER_REVEAL_DELAY_THRESHOLD_MS,
      exceedsThreshold: false,
      shouldShowDelayNotice: false,
      tone: 'neutral',
      label: keyReleased ? 'Released (15-30s)' : 'Waiting (15-30s)',
      guidance:
        'Above typical 4-15s window (mainnet 26h max 14.8s), still under the 30s delay-notice threshold.',
    };
  }

  return {
    state: 'normal',
    elapsedMs: elapsedAfterUnlockMs,
    thresholdMs: SHUTTER_REVEAL_DELAY_THRESHOLD_MS,
    exceedsThreshold: false,
    shouldShowDelayNotice: false,
    tone: 'ok',
    label: keyReleased ? 'Normal release (4-15s)' : 'Normal window (4-15s)',
    guidance:
      'Within typical 4-15s keyper release window (26h mainnet median 6.4s, max 14.8s). Keep standard reveal UI.',
  };
}

export function isWithinChiadoBootnodeOutageWindow(timestamp: string | number): boolean {
  const tsMs = typeof timestamp === 'number' ? timestamp : Date.parse(timestamp);
  if (!Number.isFinite(tsMs)) return false;
  return tsMs >= CHIADO_BOOTNODE_OUTAGE_WINDOW.startMs && tsMs <= CHIADO_BOOTNODE_OUTAGE_WINDOW.endMs;
}

/**
 * Identifies Chiado `poll_decryption_key` stalls inside the confirmed Dec 7-11
 * Chiado P2P bootnode outage window (2026-12-07T00:00:00Z to 2026-12-11T23:00:00Z).
 * Strictly preserves failure-stage separation: pre-key (`register_identity`, `get_data`,
 * `encrypt`) and post-key (`decrypt`, `verify_plaintext`) failures return false.
 */
export function isChiadoBootnodeOutageStall(
  run: Pick<CanaryRunRecord, 'network' | 'pass' | 'failed_stage' | 'timestamp'>,
): boolean {
  if (run.network !== 'chiado') return false;
  if (run.pass) return false;
  if (run.failed_stage !== 'poll_decryption_key') return false;
  return isWithinChiadoBootnodeOutageWindow(run.timestamp);
}

export interface CanaryRecoveryStats {
  totalRuns: number;
  cumulativePassCount: number;
  cumulativePassRatePct: number | null;
  bootnodeOutageStallCount: number;
  nonOutageFailureCount: number;
  postRecoveryTotal: number;
  postRecoveryPassCount: number;
  postRecoveryPassRatePct: number | null;
  postRecoveryConsecutivePasses: number;
  firstPostRecoveryTimestamp: string | null;
  exceededRevealThresholdCount: number;
  maxObservedReleaseDelayMs: number | null;
}

function roundPct(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return Math.round((numerator / denominator) * 10_000) / 100;
}

export function computeCanaryRecoveryStats(
  runs: readonly CanaryRunRecord[],
): CanaryRecoveryStats {
  const sorted = [...runs]
    .map((run) => ({ run, tsMs: Date.parse(run.timestamp) }))
    .filter((item) => Number.isFinite(item.tsMs))
    .sort((a, b) => a.tsMs - b.tsMs);

  let cumulativePassCount = 0;
  let bootnodeOutageStallCount = 0;
  let nonOutageFailureCount = 0;
  let exceededRevealThresholdCount = 0;
  let maxObservedReleaseDelayMs: number | null = null;

  const postRecoveryItems: typeof sorted = [];

  for (const item of sorted) {
    const { run, tsMs } = item;
    if (run.pass) {
      cumulativePassCount++;
      if (run.key_release_delay_ms != null && Number.isFinite(run.key_release_delay_ms)) {
        if (run.key_release_delay_ms >= SHUTTER_REVEAL_DELAY_THRESHOLD_MS) {
          exceededRevealThresholdCount++;
        }
        if (
          maxObservedReleaseDelayMs == null ||
          run.key_release_delay_ms > maxObservedReleaseDelayMs
        ) {
          maxObservedReleaseDelayMs = run.key_release_delay_ms;
        }
      }
    } else if (isChiadoBootnodeOutageStall(run)) {
      bootnodeOutageStallCount++;
    } else {
      nonOutageFailureCount++;
    }

    if (tsMs > CHIADO_BOOTNODE_OUTAGE_WINDOW.endMs) {
      postRecoveryItems.push(item);
    }
  }

  let postRecoveryPassCount = 0;
  for (const item of postRecoveryItems) {
    if (item.run.pass) postRecoveryPassCount++;
  }

  // Trailing consecutive passing runs after the Dec 11 recovery boundary
  let postRecoveryConsecutivePasses = 0;
  for (let i = postRecoveryItems.length - 1; i >= 0; i--) {
    if (postRecoveryItems[i]!.run.pass) {
      postRecoveryConsecutivePasses++;
    } else {
      break;
    }
  }

  return {
    totalRuns: sorted.length,
    cumulativePassCount,
    cumulativePassRatePct: roundPct(cumulativePassCount, sorted.length),
    bootnodeOutageStallCount,
    nonOutageFailureCount,
    postRecoveryTotal: postRecoveryItems.length,
    postRecoveryPassCount,
    postRecoveryPassRatePct: roundPct(postRecoveryPassCount, postRecoveryItems.length),
    postRecoveryConsecutivePasses,
    firstPostRecoveryTimestamp: postRecoveryItems[0]?.run.timestamp ?? null,
    exceededRevealThresholdCount,
    maxObservedReleaseDelayMs,
  };
}
