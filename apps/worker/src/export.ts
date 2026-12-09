import {
  csvSafeCell,
  type CanaryRunRecord,
  type PulseSnapshot,
  type SlaDailyRollupBucket,
  type SlaExportDataset,
} from '@shutterpulse/shared';
import { normalizeCanaryRecord, normalizePulseSnapshot } from './kv-store.js';

export const SLA_EXPORT_SCHEMA_VERSION = 'shutterpulse-sla-v1' as const;

export const SLA_EXPORT_CSV_HEADERS = [
  'schema_version',
  'record_type',
  'date_or_timestamp',
  'pulse_samples',
  'chiado_healthy_samples',
  'chiado_5xx_samples',
  'mainnet_healthy_samples',
  'canary_runs',
  'canary_decrypted_runs',
  'canary_stalled_runs',
  'avg_chiado_latency_ms',
  'chiado_signer_min_xdai',
  'mainnet_signer_min_xdai',
  'b2_confirmed_count',
  'b2_inconclusive_count',
  'canary_run_id',
  'canary_failed_stage',
  'canary_tx_hash',
  'diagnostic_note',
] as const;

export function buildSlaExportDataset(params: {
  dailyRollup: SlaDailyRollupBucket[];
  pulseHistory: PulseSnapshot[];
  canaryHistory: CanaryRunRecord[];
  latestPulse: PulseSnapshot | null;
  nowIso: string;
}): SlaExportDataset {
  const recentPulses = params.pulseHistory.map(normalizePulseSnapshot);
  const recentCanaries = params.canaryHistory.map(normalizeCanaryRecord);
  const latestNormalized = params.latestPulse
    ? normalizePulseSnapshot(params.latestPulse)
    : recentPulses[recentPulses.length - 1] ?? null;

  return {
    schemaVersion: SLA_EXPORT_SCHEMA_VERSION,
    generatedAt: params.nowIso,
    service: 'shutterpulse',
    dailyRollup: params.dailyRollup,
    recentPulses,
    recentCanaries,
    currentRunway: latestNormalized?.signer_balances ?? null,
  };
}

function csvRow(cells: Array<string | number | boolean | null | undefined>): string {
  return cells.map((cell) => csvSafeCell(cell)).join(',');
}

/**
 * Serialize SlaExportDataset into strict RFC 4180 CSV (\r\n line endings).
 * Every cell passes through csvSafeCell (private IP redaction + CSV formula-injection guard).
 */
export function serializeSlaExportCsv(dataset: SlaExportDataset): string {
  const lines: string[] = [csvRow([...SLA_EXPORT_CSV_HEADERS])];

  for (const day of dataset.dailyRollup) {
    const uptimeNote =
      day.pulseSamples > 0
        ? `chiado_uptime_pct=${((day.chiadoHealthySamples / day.pulseSamples) * 100).toFixed(2)}`
        : 'canary_only_day';
    lines.push(
      csvRow([
        dataset.schemaVersion,
        'daily_rollup',
        day.date,
        day.pulseSamples,
        day.chiadoHealthySamples,
        day.chiado5xxSamples,
        day.mainnetHealthySamples,
        day.canaryRuns,
        day.canaryDecryptedRuns,
        day.canaryStalledRuns,
        day.avgChiadoLatencyMs,
        day.chiadoSignerMinXdai,
        day.mainnetSignerMinXdai,
        day.b2ConfirmedCount,
        day.b2InconclusiveCount,
        '',
        '',
        '',
        uptimeNote,
      ]),
    );
  }

  for (const run of dataset.recentCanaries) {
    const note = run.sanitized_error ?? 'Plaintext & decrypt_commitment verified';
    lines.push(
      csvRow([
        dataset.schemaVersion,
        'canary_run',
        run.timestamp,
        '',
        '',
        run.http_5xx_seen,
        '',
        1,
        run.pass ? 1 : 0,
        !run.pass && run.failed_stage === 'poll_decryption_key' ? 1 : 0,
        run.register_latency_ms,
        '',
        '',
        '',
        '',
        run.run_id,
        run.failed_stage ?? '',
        run.tx_hash ?? '',
        note,
      ]),
    );
  }

  if (dataset.currentRunway) {
    const { chiado, mainnet } = dataset.currentRunway;
    const runwayNote = `chiado_est_regs=${chiado.estimated_registrations_left}; mainnet_est_regs=${mainnet.estimated_registrations_left}; rpc_only_mainnet=true`;
    lines.push(
      csvRow([
        dataset.schemaVersion,
        'current_runway',
        chiado.checked_at || dataset.generatedAt,
        '',
        '',
        '',
        mainnet.balance_xdai >= 0 && mainnet.block_number > 0 ? 1 : 0,
        '',
        '',
        '',
        '',
        chiado.balance_xdai >= 0 ? chiado.balance_xdai : null,
        mainnet.balance_xdai >= 0 ? mainnet.balance_xdai : null,
        '',
        '',
        '',
        '',
        '',
        runwayNote,
      ]),
    );
  }

  return lines.join('\r\n') + '\r\n';
}
