import { useState } from 'react';
import { Download, ExternalLink, ShieldCheck } from 'lucide-react';
import { SHUTTER_NETWORKS } from '@shutterpulse/shared';
import type { KnownBugRecord, PulseSnapshot, TelemetryBundle } from '../types';
import { getSlaExportUrl } from '../lib/api';
import { formatDurationBetween, formatUtcTime, shortHash } from '../lib/format';
import { StatusBadge, type BadgeTone } from './StatusBadge';

interface ReadinessLedgerTabProps {
  bundle: TelemetryBundle;
}

const CONCISE_BUG_COPY: Record<
  KnownBugRecord['id'],
  { title: string; summary: string; target: string }
> = {
  B1: {
    title: 'Chiado Eon-16 Key-Release Stall & 500/502 Refusals',
    summary: 'On-chain registration succeeds, but key release stalls 404 with 500/502s.',
    target: '/api/time/get_decryption_key',
  },
  B2: {
    title: 'Concatenated Multi-JSON on HTTP 400 Compile Errors',
    summary: 'Missing return double-writes JSON on 400s, crashing JSON.parse().',
    target: 'crypto.go & error.go',
  },
  B3: {
    title: 'README Event-Trigger cURL Fails Compile Validation',
    summary: 'Reversed Solidity syntax & integer number: 25433 break requests.',
    target: 'README.md (L177, L187)',
  },
  B4: {
    title: 'Swagger /docs Redirect Lands on HTTP 404',
    summary: 'GET /docs redirects to /docs/ (404) instead of /docs/index.html.',
    target: '/docs → /docs/ (404)',
  },
  B5: {
    title: 'shutter-sdk Fails in Edge & Bundles ~1.1 MB WASM',
    summary: 'Throws in Workers/Edge; solved by 31.88 KB pure-JS engine.',
    target: 'shutter-sdk get-blst.ts:26',
  },
};

function bugStatusBadge(
  bug: KnownBugRecord,
  pulse: PulseSnapshot | null,
): { tone: BadgeTone; label: string } {
  if (bug.live_detected === true) {
    if (bug.id === 'B5') return { tone: 'ok', label: 'Mitigated in ShutterPulse' };
    if (bug.status === 'pr-ready') return { tone: 'warn', label: 'Detected Live · PR Ready' };
    return { tone: 'err', label: 'Detected Live' };
  }
  if (bug.live_detected === false) {
    return { tone: 'ok', label: 'Resolved on Live API' };
  }
  if (bug.id === 'B2' || bug.id === 'B4') {
    if (!pulse) {
      return { tone: 'neutral', label: 'Inconclusive (Awaiting Probe)' };
    }
    const probeId = bug.id === 'B2' ? 'chiado_event_compile_b2_check' : 'chiado_docs_slash';
    const probe = pulse.probes.find((p) => p.id === probeId);
    if (!probe || probe.status_code >= 500 || probe.status_code === 0) {
      return { tone: 'warn', label: 'Inconclusive (Upstream 5xx)' };
    }
    return { tone: 'warn', label: `Inconclusive (HTTP ${probe.status_code})` };
  }
  switch (bug.status) {
    case 'pr-ready':
      return { tone: 'info', label: 'Upstream PR Ready' };
    case 'mitigated':
      return { tone: 'ok', label: 'Mitigated in ShutterPulse' };
    case 'active':
      return { tone: 'err', label: 'Active Incident' };
    default:
      return { tone: 'neutral', label: 'Tracked' };
  }
}

function resolveUpstreamRef(ref: string): { href: string; label: string } | null {
  const trimmed = ref.trim();
  if (!trimmed) return null;

  if (/^https:\/\//i.test(trimmed)) {
    const ghPrOrIssue = trimmed.match(
      /^https:\/\/github\.com\/[^/]+\/([^/]+)\/(pull|issues)\/(\d+)(?:[/?#].*)?$/i,
    );
    if (ghPrOrIssue) {
      const [, repo, , num] = ghPrOrIssue;
      return { href: trimmed, label: `${repo}#${num}` };
    }
    const ghRepo = trimmed.match(/^https:\/\/github\.com\/([^/]+\/[^/?#]+)\/?$/i);
    if (ghRepo) {
      return { href: trimmed, label: ghRepo[1]! };
    }
    return { href: trimmed, label: trimmed.replace(/^https:\/\//i, '') };
  }

  const issueMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)#(\d+)$/);
  if (issueMatch) {
    const [, owner, repo, num] = issueMatch;
    return {
      href: `https://github.com/${owner}/${repo}/issues/${num}`,
      label: `${repo}#${num}`,
    };
  }

  const repoMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\s+(.+))?$/);
  if (repoMatch) {
    const [, owner, repo, suffix] = repoMatch;
    return {
      href: `https://github.com/${owner}/${repo}`,
      label: suffix ? `${repo} (${suffix})` : `${owner}/${repo}`,
    };
  }

  return null;
}

export function ReadinessLedgerTab({ bundle }: ReadinessLedgerTabProps) {
  const [filter, setFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const { incidents, known_bugs } = bundle.incidents;
  const latestPulse = bundle.overview.pulse;

  const openCount = incidents.filter((i) => i.status === 'open').length;
  const resolvedCount = incidents.filter((i) => i.status === 'resolved').length;
  const filteredIncidents = incidents.filter((i) => {
    if (filter === 'open') return i.status === 'open';
    if (filter === 'resolved') return i.status === 'resolved';
    return true;
  });

  return (
    <div className="view-stack">
      {/* Header panel */}
      <section className="panel" aria-labelledby="ledger-heading">
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <div>
            <h1 id="ledger-heading" className="section-heading">
              Production Readiness Ledger
            </h1>
            <p className="section-desc">
              Live Chiado incident log &amp; empirical B1–B5 conversion audit (private IPs scrubbed).
            </p>
          </div>
          <div className="btn-row">
            <StatusBadge
              tone={openCount > 0 ? 'err' : 'ok'}
              label={openCount > 0 ? `${openCount} Open Incident${openCount > 1 ? 's' : ''}` : '0 Open Incidents'}
              withDot
            />
            <StatusBadge tone="info" label="B1–B5 Empirical Audit" icon="shield" />
            <a
              href={getSlaExportUrl('csv')}
              download="shutterpulse-sla-export.csv"
              className="btn btn-sm"
              aria-label="Download SLA CSV"
              title="Download SLA CSV"
            >
              <Download size={14} aria-hidden="true" />
              <span>CSV</span>
            </a>
            <a
              href={getSlaExportUrl('json')}
              download="shutterpulse-sla-export.json"
              className="btn btn-sm"
              aria-label="Download SLA JSON"
              title="Download SLA JSON"
            >
              <Download size={14} aria-hidden="true" />
              <span>JSON</span>
            </a>
          </div>
        </div>
      </section>

      {/* B1–B5 Empirical Conversion Audit Table */}
      <section className="panel" aria-labelledby="bugs-table-heading">
        <div className="panel-header">
          <div>
            <h2 id="bugs-table-heading" className="panel-title">
              Verified Production Blockers &amp; Upstream PR Audit (B1–B5)
            </h2>
            <p className="panel-subtitle">
              Live 15m/1h verification · HTTP 5xx renders Inconclusive, never false-green.
            </p>
          </div>
        </div>

        <div className="table-region" tabIndex={0} role="region" aria-labelledby="bugs-table-heading">
          <table className="data-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Live Status</th>
                <th>Blocker &amp; Root Cause</th>
                <th>Affected Target</th>
                <th>Upstream Reference</th>
              </tr>
            </thead>
            <tbody>
              {known_bugs.map((bug) => {
                const badge = bugStatusBadge(bug, latestPulse);
                const copy = CONCISE_BUG_COPY[bug.id];
                return (
                  <tr key={bug.id}>
                    <td data-label="ID">
                      <code
                        className="mono"
                        style={{
                          fontWeight: 700,
                          color: 'var(--ink-primary)',
                          fontSize: '13px',
                        }}
                      >
                        {bug.id}
                      </code>
                    </td>
                    <td data-label="Live Status">
                      <StatusBadge tone={badge.tone} label={badge.label} withDot />
                    </td>
                    <td data-label="Blocker & Root Cause">
                      <div style={{ fontWeight: 600, color: 'var(--ink-primary)', marginBottom: '2px' }}>
                        {copy?.title ?? bug.title}
                      </div>
                      <div style={{ color: 'var(--ink-secondary)', fontSize: '13px' }} title={bug.summary}>
                        {copy?.summary ?? bug.summary}
                      </div>
                    </td>
                    <td data-label="Affected Target">
                      <code
                        className="hex-wrap"
                        style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}
                        title={bug.target}
                      >
                        {copy?.target ?? bug.target}
                      </code>
                    </td>
                    <td data-label="Upstream Reference">
                      {(() => {
                        const resolved = resolveUpstreamRef(bug.upstream_ref);
                        if (!resolved) {
                          return (
                            <span className="mono" style={{ fontSize: '12px', color: 'var(--accent-ink)' }}>
                              {bug.upstream_ref}
                            </span>
                          );
                        }
                        return (
                          <a
                            href={resolved.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="evidence-link"
                          >
                            <span>{resolved.label}</span>
                            <ExternalLink size={12} style={{ flexShrink: 0 }} aria-hidden="true" />
                          </a>
                        );
                      })()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Live Incident Timeline */}
      <section className="panel" aria-labelledby="incidents-timeline-heading">
        <div className="panel-header">
          <div>
            <h2 id="incidents-timeline-heading" className="panel-title">
              Automated Incident Timeline
            </h2>
            <p className="panel-subtitle">
              State-transition KV log + 14d rollup (≤380 free writes/day).
            </p>
          </div>

          <div className="pill-group" role="group" aria-label="Filter incidents by status">
            <button
              type="button"
              className="pill-option"
              aria-pressed={filter === 'all'}
              onClick={() => setFilter('all')}
            >
              All ({incidents.length})
            </button>
            <button
              type="button"
              className="pill-option"
              aria-pressed={filter === 'open'}
              onClick={() => setFilter('open')}
            >
              Open ({openCount})
            </button>
            <button
              type="button"
              className="pill-option"
              aria-pressed={filter === 'resolved'}
              onClick={() => setFilter('resolved')}
            >
              Resolved ({resolvedCount})
            </button>
          </div>
        </div>

        {filteredIncidents.length === 0 ? (
          <div className="callout callout-ok">
            <div className="callout-body">
              No {filter === 'all' ? '' : `${filter} `}incidents recorded in the active timeline.
            </div>
          </div>
        ) : (
          <div className="incident-list">
            {filteredIncidents.map((inc) => (
              <article
                key={inc.id}
                className={`incident-card ${inc.status} ${inc.severity}`}
              >
                <div className="callout-head">
                  <div className="callout-title">
                    <StatusBadge
                      tone={inc.status === 'resolved' ? 'ok' : inc.severity === 'critical' ? 'err' : inc.severity === 'warning' ? 'warn' : 'info'}
                      label={inc.status === 'open' ? `Open · ${inc.severity}` : 'Resolved'}
                      withDot
                    />
                    <span>{inc.title}</span>
                  </div>
                  <StatusBadge tone="neutral" label={inc.subsystem} />
                </div>

                <p className="callout-body">{inc.summary}</p>

                <div className="evidence-strip">
                  <span className="tabular">
                    Opened: <strong>{formatUtcTime(inc.opened_at)}</strong>
                  </span>
                  <span className="tabular">
                    {inc.resolved_at
                      ? `Resolved: ${formatUtcTime(inc.resolved_at)} (Duration ${formatDurationBetween(inc.opened_at, inc.resolved_at)})`
                      : `Ongoing for ${formatDurationBetween(inc.opened_at, null)}`}
                  </span>
                  {inc.evidence?.status_code != null && (
                    <span className="mono">HTTP {inc.evidence.status_code}</span>
                  )}
                  {inc.evidence?.tx_hash && (
                    <a
                      href={`${SHUTTER_NETWORKS.chiado.explorerTxBase}${inc.evidence.tx_hash}`}
                      target="_blank"
                      rel="noreferrer"
                      className="evidence-link"
                    >
                      <span>Tx {shortHash(inc.evidence.tx_hash, 12, 8)}</span>
                      <ExternalLink size={12} aria-hidden="true" />
                    </a>
                  )}
                  {inc.evidence?.identity && (
                    <span className="hex-wrap" style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                      Identity {shortHash(inc.evidence.identity, 10, 6)}
                    </span>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Architecture & Cost Safety Guarantees */}
      <section className="panel" aria-labelledby="safety-arch-heading">
        <div className="panel-header" style={{ marginBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ShieldCheck size={18} style={{ color: 'var(--ok-ink)' }} aria-hidden="true" />
            <h2 id="safety-arch-heading" className="panel-title">
              Operational Safety &amp; Zero-Cost Architecture Guarantees
            </h2>
          </div>
        </div>
        <div className="grid-2">
          <div className="signer-card">
            <span className="signer-network">Worker CPU &amp; KV Budget Guard</span>
            <p className="callout-body">
              <strong>&lt;2 ms Worker CPU</strong> (10 ms cap) via client/Actions BLS12-381 · <strong>&le;380 / 1,000</strong> KV writes/day.
            </p>
          </div>
          <div className="signer-card">
            <span className="signer-network">Mainnet Quota &amp; Privacy Guard</span>
            <p className="callout-body">
              Zero Mainnet Shutter API calls (public RPC only) · RFC1918 keyper IPs redacted before storage.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
