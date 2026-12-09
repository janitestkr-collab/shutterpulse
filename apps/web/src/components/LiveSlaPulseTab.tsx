import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Fuel,
  Play,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { SHUTTER_NETWORKS } from '@shutterpulse/shared';
import type { EndpointProbe, SignerBalanceSnapshot, TelemetryBundle } from '../types';
import {
  copyToClipboard,
  formatInt,
  formatMs,
  formatPct,
  formatRelativeAge,
  formatRunwayCount,
  formatUtcTime,
  formatXdai,
  shortHash,
} from '../lib/format';
import { getSlaExportUrl, triggerLightweightProbe, type ProbeTriggerResult } from '../lib/api';
import { LatencyChart } from './LatencyChart';
import { StatusBadge, serviceStatusMeta, type BadgeTone } from './StatusBadge';

function triStateBugSummaryBadge(
  bugId: 'B2' | 'B4',
  detected: boolean | null,
  probe?: EndpointProbe,
): { tone: BadgeTone; label: string } {
  if (detected === true) {
    return bugId === 'B2'
      ? { tone: 'warn', label: 'B2 Multi-JSON 400 Active' }
      : { tone: 'info', label: 'B4 /docs/ 404 Active' };
  }
  if (detected === false) {
    return { tone: 'ok', label: `${bugId} Resolved` };
  }
  if (probe && probe.status_code > 0 && probe.status_code < 500) {
    return { tone: 'warn', label: `${bugId} Inconclusive (HTTP ${probe.status_code})` };
  }
  return { tone: 'warn', label: `${bugId} Inconclusive (Upstream 5xx)` };
}

interface LiveSlaPulseTabProps {
  bundle: TelemetryBundle;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onJumpToLedger: () => void;
}

function SignerCard({
  title,
  snapshot,
  explorerAddressUrl,
  quotaProtected,
}: {
  title: string;
  snapshot: SignerBalanceSnapshot;
  explorerAddressUrl: string;
  quotaProtected?: boolean;
}) {
  const alertTone =
    snapshot.alert_level === 'critical'
      ? 'err'
      : snapshot.alert_level === 'warning'
        ? 'warn'
        : 'ok';
  const alertLabel =
    snapshot.alert_level === 'critical'
      ? 'Critical (< 0.1 xDAI)'
      : snapshot.alert_level === 'warning'
        ? 'Warning (< 0.5 xDAI)'
        : 'Healthy Runway';

  // Visual bar scaled against 5.0 xDAI full gauge (thresholds: 0.1 critical, 0.5 warning)
  const pct = snapshot.balance_xdai < 0 ? 0 : Math.min(100, Math.max(4, (snapshot.balance_xdai / 5) * 100));

  return (
    <div className="signer-card">
      <div className="signer-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <Fuel size={16} strokeWidth={2} style={{ color: 'var(--accent-ink)' }} aria-hidden="true" />
          <span className="signer-network">{title}</span>
          {quotaProtected && (
            <StatusBadge tone="info" label="RPC-Only · Quota Protected" icon="shield" />
          )}
        </div>
        <StatusBadge tone={alertTone} label={alertLabel} withDot />
      </div>

      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <div className="signer-balance tabular">{formatXdai(snapshot.balance_xdai)}</div>
        <div
          className="tabular"
          style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}
          title={`Estimated ${formatInt(snapshot.estimated_registrations_left)} registrations at current RPC gas price (1 Gwei min floor)`}
        >
          ~<strong>{formatRunwayCount(snapshot.estimated_registrations_left)}</strong> registrations left
        </div>
      </div>

      <div
        className="runway-track"
        role="progressbar"
        aria-label={`${title} signer balance runway`}
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className={`runway-fill ${snapshot.alert_level}`} style={{ width: `${pct}%` }} />
      </div>

      <div className="kv-list">
        <div className="kv-item">
          <span className="kv-key">Signer Address</span>
          <a
            href={explorerAddressUrl}
            target="_blank"
            rel="noreferrer"
            className="evidence-link"
          >
            <span>{shortHash(snapshot.address, 10, 6)}</span>
            <ExternalLink size={12} aria-hidden="true" />
          </a>
        </div>
        <div className="kv-item">
          <span className="kv-key">Alert Thresholds</span>
          <span className="kv-val">Warn &lt; 0.5 · Critical &lt; 0.1 xDAI</span>
        </div>
        <div className="kv-item">
          <span className="kv-key">RPC Block / Latency</span>
          <span className="kv-val mono">
            #{formatInt(snapshot.block_number)} · {formatMs(snapshot.rpc_latency_ms)}
          </span>
        </div>
        <div className="kv-item">
          <span className="kv-key">Gas Model</span>
          <span className="kv-val">~46,860 gas / register tx</span>
        </div>
      </div>
    </div>
  );
}

export function LiveSlaPulseTab({
  bundle,
  loading,
  onRefresh,
  onJumpToLedger,
}: LiveSlaPulseTabProps) {
  const { overview, history, source, errorNote } = bundle;
  const { pulse, canary, sla_24h, incidents, signer_balances } = overview;

  const [probing, setProbing] = useState(false);
  const [probeFeedback, setProbeFeedback] = useState<ProbeTriggerResult | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const id = window.setInterval(() => {
      setCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldownSec]);

  async function handleRunProbe() {
    if (probing || cooldownSec > 0) return;
    setProbing(true);
    setProbeFeedback(null);
    const result = await triggerLightweightProbe();
    setProbeFeedback(result);
    setProbing(false);
    if (result.rateLimited && result.retryAfterSec > 0) {
      setCooldownSec(result.retryAfterSec);
    }
    if (result.ok) {
      setCooldownSec(60);
      await onRefresh();
    }
  }

  async function handleCopyText(key: string, value: string) {
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedId(key);
      window.setTimeout(() => setCopiedId(null), 1600);
    }
  }

  const statusMeta = serviceStatusMeta(overview.effective_status);
  const primaryIncident =
    incidents.find((i) => i.subsystem === 'chiado-key-release') ??
    incidents.find((i) => i.severity === 'critical') ??
    incidents[0] ??
    null;

  const keyReleaseStalled = Boolean(canary && !canary.pass && canary.failed_stage === 'poll_decryption_key');
  const sortedCanaries = [...history.canary_history].reverse();

  return (
    <div className="view-stack">
      {/* 1. 5-Second Live Status Hero */}
      <section className={`status-hero state-${overview.effective_status}`} aria-labelledby="pulse-hero-heading">
        <div className="hero-top">
          <div className="hero-headline-group">
            <div className="hero-title-row">
              <StatusBadge tone={statusMeta.tone} label={statusMeta.label} withDot />
              {source === 'fallback' ? (
                <StatusBadge tone="warn" label="Offline Stage-2 Baseline" icon="info" />
              ) : (
                <StatusBadge tone="info" label="Live Worker Telemetry" icon="check" />
              )}
              {pulse?.chiado_eon != null && (
                <StatusBadge tone="neutral" label={`Chiado Eon ${pulse.chiado_eon}`} />
              )}
            </div>

            <h1 id="pulse-hero-heading" className="hero-title">
              {statusMeta.headline}
            </h1>

            <div className="hero-meta-row">
              <span className="meta-item tabular">
                Last Probe: <strong>{pulse ? formatUtcTime(pulse.timestamp) : 'Awaiting first probe'}</strong>
                {pulse && ` (${formatRelativeAge(pulse.timestamp)})`}
              </span>
              <span className="meta-item tabular">
                Last BLS12-381 Canary:{' '}
                <strong>{canary ? formatRelativeAge(canary.timestamp) : 'No canary ingested'}</strong>
              </span>
              <span className="meta-item">
                Cadence: 15m Worker probes · hourly (:17 UTC) GitHub Actions real crypto E2E
              </span>
              {overview.sla_cumulative && overview.sla_cumulative.days_tracked > 0 && (
                <span className="meta-item tabular">
                  14d Rollup:{' '}
                  <strong>
                    {formatInt(overview.sla_cumulative.total_pulse_samples)} probes ·{' '}
                    {formatInt(overview.sla_cumulative.total_canary_runs)} canaries
                  </strong>
                </span>
              )}
            </div>
          </div>

          <div className="btn-row">
            <button
              type="button"
              className="btn"
              onClick={() => void onRefresh()}
              disabled={loading}
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span>{loading ? 'Refreshing…' : 'Refresh'}</span>
            </button>

            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleRunProbe()}
              disabled={probing || cooldownSec > 0}
            >
              <Play size={15} aria-hidden="true" />
              <span>
                {probing
                  ? 'Probing Chiado…'
                  : cooldownSec > 0
                    ? `Probe Cooldown (${cooldownSec}s)`
                    : 'Run Lightweight Probe'}
              </span>
            </button>

            <a
              href={getSlaExportUrl('csv')}
              download="shutterpulse-sla-export.csv"
              className="btn btn-sm"
            >
              <Download size={14} aria-hidden="true" />
              <span>Download SLA CSV</span>
            </a>

            <a
              href={getSlaExportUrl('json')}
              download="shutterpulse-sla-export.json"
              className="btn btn-sm"
            >
              <Download size={14} aria-hidden="true" />
              <span>Download SLA JSON</span>
            </a>
          </div>
        </div>

        {source === 'fallback' && errorNote && (
          <div className="callout callout-info" role="status">
            <div className="callout-body">
              <strong>Static preview mode:</strong> {errorNote} Live telemetry automatically activates once served by Cloudflare Worker <code className="mono">/api/*</code>.
            </div>
          </div>
        )}

        {probeFeedback && (
          <div
            className={`callout ${probeFeedback.ok ? 'callout-ok' : probeFeedback.rateLimited ? 'callout-warn' : 'callout-err'}`}
            role="status"
          >
            <div className="callout-body">{probeFeedback.message}</div>
          </div>
        )}

        {/* Active Incident Callout (e.g., B1 Chiado Eon-16 Key-Release Stall) */}
        {primaryIncident && (
          <div
            className={`callout ${primaryIncident.severity === 'critical' ? 'callout-err' : 'callout-warn'}`}
            role="alert"
          >
            <div className="callout-head">
              <div className="callout-title">
                <AlertTriangle size={17} strokeWidth={2} aria-hidden="true" />
                <span>{primaryIncident.title}</span>
              </div>
              <div className="btn-row">
                <StatusBadge
                  tone={primaryIncident.severity === 'critical' ? 'err' : 'warn'}
                  label={`Open · ${primaryIncident.subsystem}`}
                />
                <button type="button" className="btn btn-sm" onClick={onJumpToLedger}>
                  View Incident Ledger
                </button>
              </div>
            </div>

            <p className="callout-body">{primaryIncident.summary}</p>

            <div className="evidence-strip">
              {canary && !canary.pass && (
                <span>
                  Failed Stage: <code className="mono">{canary.failed_stage ?? 'unknown'}</code>
                </span>
              )}
              {canary && canary.poll_attempts > 0 && (
                <span className="tabular">
                  Polls: <strong>{canary.poll_attempts}</strong> · Upstream 5xx:{' '}
                  <strong>{canary.http_5xx_seen}</strong>
                </span>
              )}
              {(primaryIncident.evidence?.tx_hash || canary?.tx_hash) && (
                <a
                  href={`${SHUTTER_NETWORKS.chiado.explorerTxBase}${primaryIncident.evidence?.tx_hash ?? canary?.tx_hash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="evidence-link"
                >
                  <span>
                    Tx {shortHash(primaryIncident.evidence?.tx_hash ?? canary?.tx_hash, 12, 8)}
                  </span>
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              )}
              {(primaryIncident.evidence?.identity || canary?.identity) && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    void handleCopyText(
                      'incident-id',
                      primaryIncident.evidence?.identity ?? canary?.identity ?? '',
                    )
                  }
                >
                  {copiedId === 'incident-id' ? <Check size={13} /> : <Copy size={13} />}
                  <span className="mono">
                    {copiedId === 'incident-id'
                      ? 'Identity Copied'
                      : `ID ${shortHash(primaryIncident.evidence?.identity ?? canary?.identity, 10, 6)}`}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 2. 4 KPI Instrument Bar */}
      <section className="kpi-grid" aria-label="24-hour SLA summary metrics">
        <div className="kpi-cell">
          <span className="kpi-label">24h Canary Pass Rate</span>
          <span
            className={`kpi-value ${
              sla_24h.canary_pass_rate_24h == null
                ? ''
                : sla_24h.canary_pass_rate_24h >= 95
                  ? 'tone-ok'
                  : sla_24h.canary_pass_rate_24h >= 50
                    ? 'tone-warn'
                    : 'tone-err'
            }`}
          >
            {formatPct(sla_24h.canary_pass_rate_24h)}
          </span>
          <span className="kpi-detail">
            {sla_24h.canary_pass_count_24h} / {sla_24h.canary_runs_24h} real BLS12-381 runs passed
          </span>
        </div>

        <div className="kpi-cell">
          <span className="kpi-label">Register Latency (p50 / p95)</span>
          <span className="kpi-value">{formatMs(sla_24h.p50_register_ms)}</span>
          <span className="kpi-detail">
            p95 {formatMs(sla_24h.p95_register_ms)} · on-chain Chiado confirmation
          </span>
        </div>

        <div className="kpi-cell">
          <span className="kpi-label">Key-Release Delay</span>
          <span
            className={`kpi-value ${
              keyReleaseStalled ? 'tone-err' : sla_24h.p50_key_release_ms != null ? 'tone-ok' : ''
            }`}
          >
            {keyReleaseStalled ? 'Stalled' : formatMs(sla_24h.p50_key_release_ms)}
          </span>
          <span className="kpi-detail">
            {keyReleaseStalled
              ? `Latest run timed out (${canary?.poll_attempts ?? 0} polls) · Last pass p50 ${formatMs(sla_24h.p50_key_release_ms)}`
              : `p95 ${formatMs(sla_24h.p95_key_release_ms)} past decryptionTimestamp`}
          </span>
        </div>

        <div className="kpi-cell">
          <span className="kpi-label">Active Chiado Eon</span>
          <span className="kpi-value">
            {pulse?.chiado_eon != null ? `Eon ${pulse.chiado_eon}` : '—'}
          </span>
          <span className="kpi-detail">
            API uptime {formatPct(sla_24h.uptime_pct)} across {sla_24h.probe_count_24h} probes
          </span>
        </div>
      </section>

      {/* 3. Dual Signer Balance & Runway Panel (Brainbot #135 / #137) */}
      <section className="panel" aria-labelledby="signer-runway-heading">
        <div className="panel-header">
          <div>
            <h2 id="signer-runway-heading" className="panel-title">
              Dual Signer xDAI Balance &amp; Registration Runway
            </h2>
            <p className="panel-subtitle">
              Real-time gas-sponsorship runway via public JSON-RPC (tracks Shutter API signer depletion alerts per shutter-api #135/#137 without touching Mainnet API write quotas).
            </p>
          </div>
          <StatusBadge tone="ok" label="Zero Mainnet API Quota Used" icon="shield" />
        </div>

        {signer_balances ? (
          <div className="grid-2">
            <SignerCard
              title="Chiado Staging Signer"
              snapshot={signer_balances.chiado}
              explorerAddressUrl={`https://gnosis-chiado.blockscout.com/address/${signer_balances.chiado.address}`}
            />
            <SignerCard
              title="Gnosis Mainnet Signer"
              snapshot={signer_balances.mainnet}
              explorerAddressUrl={`https://gnosis.blockscout.com/address/${signer_balances.mainnet.address}`}
              quotaProtected
            />
          </div>
        ) : (
          <p style={{ color: 'var(--ink-muted)' }}>
            No signer balance snapshot yet. Click <strong>Run Lightweight Probe</strong> above to query Chiado &amp; Gnosis Mainnet RPCs.
          </p>
        )}
      </section>

      {/* 4. 24h Latency Chart & Live Endpoint Probe Matrix */}
      <section className="panel" aria-labelledby="probe-matrix-heading">
        <div className="panel-header">
          <div>
            <h2 id="probe-matrix-heading" className="panel-title">
              24h Endpoint Latency &amp; Live Probe Matrix
            </h2>
            <p className="panel-subtitle">
              Tracks core encryption data, Event-Trigger compilation, B2 malformed-400 regression integrity, and B4 Swagger /docs/ redirect health.
            </p>
          </div>
          {pulse && (() => {
            const b2Probe = pulse.probes.find((p) => p.id === 'chiado_event_compile_b2_check');
            const b4Probe = pulse.probes.find((p) => p.id === 'chiado_docs_slash');
            const b2Badge = triStateBugSummaryBadge('B2', pulse.malformed_400_bug_present, b2Probe);
            const b4Badge = triStateBugSummaryBadge('B4', pulse.docs_slash_404_present, b4Probe);
            return (
              <div className="btn-row">
                <StatusBadge tone={b2Badge.tone} label={b2Badge.label} />
                <StatusBadge tone={b4Badge.tone} label={b4Badge.label} />
              </div>
            );
          })()}
        </div>

        <div className="view-stack">
          <LatencyChart pulseHistory={history.pulse_history} canaryHistory={history.canary_history} />

          {pulse && pulse.probes.length > 0 ? (
            <div className="probe-list" role="list" aria-label="Latest Chiado endpoint probes">
              {pulse.probes.map((probe) => {
                const isRegressionCheck =
                  probe.id === 'chiado_event_compile_b2_check' || probe.id === 'chiado_docs_slash';
                const isUpstreamOutage = probe.status_code >= 500 || probe.status_code === 0;
                const tone = probe.ok ? 'ok' : isUpstreamOutage ? 'err' : isRegressionCheck ? 'warn' : 'err';
                const statusLabel = probe.ok
                  ? `HTTP ${probe.status_code} OK`
                  : probe.status_code > 0
                    ? `HTTP ${probe.status_code}`
                    : 'Network Error';

                return (
                  <div className="probe-row" role="listitem" key={probe.id}>
                    <div className="probe-main">
                      <span className="probe-label">{probe.label}</span>
                      <span className="probe-url">{probe.url}</span>
                      {probe.note && (
                        <span className={`probe-note ${probe.ok ? 'neutral' : ''}`}>
                          {probe.note}
                        </span>
                      )}
                    </div>
                    <span className="probe-latency">{formatMs(probe.latency_ms)}</span>
                    <StatusBadge
                      tone={tone}
                      label={statusLabel}
                      icon={probe.ok ? 'check' : isUpstreamOutage ? 'err' : isRegressionCheck ? 'warn' : 'err'}
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            <p style={{ color: 'var(--ink-muted)' }}>No endpoint probes captured yet.</p>
          )}
        </div>
      </section>

      {/* 5. Recent Real BLS12-381 Canary Runs Table */}
      <section className="panel" aria-labelledby="canary-runs-heading">
        <div className="panel-header">
          <div>
            <h2 id="canary-runs-heading" className="panel-title">
              Recent Real BLS12-381 E2E Canary Runs
            </h2>
            <p className="panel-subtitle">
              Scheduled hourly (:17 UTC) on GitHub Actions using pure-JS @shutterpulse/crypto: fetch eon key → encrypt locally → register on Chiado → poll keyper release → decrypt locally &amp; verify plaintext.
            </p>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--ink-muted)', fontSize: '12px' }}>
            <ShieldCheck size={15} aria-hidden="true" />
            <span>Internal keyper IPs automatically redacted</span>
          </div>
        </div>

        {sortedCanaries.length === 0 ? (
          <p style={{ color: 'var(--ink-muted)' }}>
            No canary runs ingested yet. Trigger the GitHub Actions workflow <code className="mono">canary.yml</code> or run <code className="mono">npm run canary:run</code> to publish a live proof.
          </p>
        ) : (
          <div className="table-region" tabIndex={0} role="region" aria-labelledby="canary-runs-heading">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Run / Timestamp</th>
                  <th>Status</th>
                  <th>Failed Stage</th>
                  <th>Register / Crypto</th>
                  <th>Key Release</th>
                  <th>On-Chain Tx</th>
                  <th>Sanitized Diagnostic</th>
                </tr>
              </thead>
              <tbody>
                {sortedCanaries.map((run) => (
                  <tr key={run.run_id}>
                    <td data-label="Run / Timestamp">
                      <div className="mono" style={{ color: 'var(--ink-primary)', fontWeight: 500, whiteSpace: 'nowrap' }}>
                        {run.run_id}
                      </div>
                      <div className="tabular" style={{ fontSize: '12px', color: 'var(--ink-muted)', whiteSpace: 'nowrap' }}>
                        {formatUtcTime(run.timestamp)}
                      </div>
                    </td>
                    <td data-label="Status">
                      <StatusBadge
                        tone={run.pass ? 'ok' : 'err'}
                        label={run.pass ? 'PASS' : 'FAIL'}
                        icon={run.pass ? 'check' : 'err'}
                      />
                    </td>
                    <td data-label="Failed Stage">
                      {run.failed_stage ? (
                        <code className="mono" style={{ color: 'var(--err-ink)', fontSize: '12px' }}>
                          {run.failed_stage}
                        </code>
                      ) : (
                        <span style={{ color: 'var(--ok-ink)' }}>None (all 6 stages)</span>
                      )}
                    </td>
                    <td data-label="Register / Crypto" className="tabular">
                      <div>Reg: {formatMs(run.register_latency_ms)}</div>
                      <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                        Enc: {formatMs(run.local_encrypt_ms)}
                        {run.local_decrypt_ms != null ? ` · Dec: ${formatMs(run.local_decrypt_ms)}` : ''}
                      </div>
                    </td>
                    <td data-label="Key Release" className="tabular">
                      {run.key_release_delay_ms != null ? (
                        <span style={{ color: 'var(--ok-ink)', fontWeight: 500 }}>
                          +{formatMs(run.key_release_delay_ms)}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--err-ink)', fontWeight: 500 }}>
                          Stalled ({run.poll_attempts} polls)
                        </span>
                      )}
                    </td>
                    <td data-label="On-Chain Tx">
                      {run.tx_hash ? (
                        <a
                          href={`${SHUTTER_NETWORKS.chiado.explorerTxBase}${run.tx_hash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="evidence-link"
                          style={{ whiteSpace: 'nowrap' }}
                        >
                          <span>{shortHash(run.tx_hash, 10, 6)}</span>
                          <ExternalLink size={12} aria-hidden="true" />
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td data-label="Sanitized Diagnostic" style={{ maxWidth: '340px' }}>
                      {run.sanitized_error ? (
                        <span style={{ color: 'var(--ink-secondary)', overflowWrap: 'anywhere' }}>
                          {run.sanitized_error}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--ok-ink)' }}>
                          Plaintext &amp; API decrypt_commitment verified
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
