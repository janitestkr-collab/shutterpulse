import { useState, type CSSProperties } from 'react';
import { Download, ExternalLink, ShieldCheck } from 'lucide-react';
import { SHUTTER_NETWORKS } from '@shutterpulse/shared';
import type { CanaryRunRecord, KnownBugRecord, PulseSnapshot, TelemetryBundle } from '../types';
import { getSlaExportUrl } from '../lib/api';
import { formatDurationBetween, formatMs, formatUtcTime, shortHash } from '../lib/format';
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
    summary: 'On-chain registration succeeds, while key release stalls 404 with intermittent 500/502s.',
    target: '/api/time/get_decryption_key',
  },
  B2: {
    title: 'Concatenated Multi-JSON on HTTP 400 Compile Errors',
    summary: 'Missing return double-writes JSON on 400s, crashing strict JSON.parse() clients.',
    target: 'crypto.go & error.go',
  },
  B3: {
    title: 'README Event-Trigger cURL Fails Compile Validation',
    summary: 'Reversed Solidity parameter order and integer number: 25433 break requests.',
    target: 'README.md (L177, L187)',
  },
  B4: {
    title: 'Swagger /docs Redirect Lands on HTTP 404',
    summary: 'GET /docs redirects to /docs/ (404) instead of /docs/index.html.',
    target: '/docs -> /docs/ (404)',
  },
  B5: {
    title: 'shutter-sdk Fails in Edge & Bundles ~1.1 MB WASM',
    summary: 'Throws in Workers/Edge; solved by 31.88 KB pure-JS engine.',
    target: 'shutter-sdk get-blst.ts:26',
  },
};

const PRE_KEY_RELEASE_STAGES = new Set(['get_data', 'encrypt', 'register_identity']);

function classifyNonStallB1Failure(
  canary: CanaryRunRecord | null,
): 'none' | 'pre-key' | 'post-key' {
  if (!canary || canary.pass || !canary.failed_stage || canary.failed_stage === 'poll_decryption_key') {
    return 'none';
  }
  if (canary.key_release_delay_ms != null || canary.failed_stage === 'decrypt' || canary.failed_stage === 'verify_plaintext') {
    return 'post-key';
  }
  if (PRE_KEY_RELEASE_STAGES.has(canary.failed_stage)) {
    return 'pre-key';
  }
  return 'pre-key';
}

function bugStatusBadge(
  bug: KnownBugRecord,
  pulse: PulseSnapshot | null,
  canary: CanaryRunRecord | null,
  isFallback: boolean,
): { tone: BadgeTone; label: string } {
  if (bug.id === 'B1') {
    const nonStallKind = classifyNonStallB1Failure(canary);
    if (nonStallKind === 'post-key' && canary) {
      return {
        tone: 'warn',
        label: isFallback
          ? `Baseline Key Released (${canary.failed_stage} failed)`
          : `Key Released (${canary.failed_stage} failed)`,
      };
    }
    if (nonStallKind === 'pre-key' && canary) {
      return {
        tone: 'warn',
        label: isFallback
          ? `Baseline Failed (${canary.failed_stage})`
          : `Inconclusive (${canary.failed_stage} failed)`,
      };
    }
  }
  if (bug.live_detected === true) {
    if (bug.id === 'B5') return { tone: 'ok', label: 'Mitigated in ShutterPulse' };
    if (isFallback) {
      return bug.status === 'pr-ready'
        ? { tone: 'warn', label: 'Baseline Observed (PR Ready)' }
        : { tone: 'warn', label: 'Observed in Baseline' };
    }
    if (bug.status === 'pr-ready') return { tone: 'warn', label: 'Detected Live (PR Ready)' };
    return { tone: 'err', label: 'Detected Live' };
  }
  if (bug.live_detected === false) {
    return { tone: 'ok', label: isFallback ? 'Resolved in Baseline' : 'Resolved on Live API' };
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
      return { tone: 'neutral', label: 'Upstream PR Ready' };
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
  const latestCanary = bundle.overview.canary;
  const isFallback = bundle.source === 'fallback';

  const openCount = incidents.filter((i) => i.status === 'open').length;
  const resolvedCount = incidents.filter((i) => i.status === 'resolved').length;
  const filteredIncidents = incidents.filter((i) => {
    if (filter === 'open') return i.status === 'open';
    if (filter === 'resolved') return i.status === 'resolved';
    return true;
  });

  return (
    <div>
      {/* 1. Title Band */}
      <section className="band-compact band-tinted" aria-labelledby="ledger-heading">
        <div className="container">
          <div className="page-title-row">
            <div>
              <h1 id="ledger-heading" className="section-heading">
                Production Readiness Ledger
              </h1>
              <p className="section-desc">
                {isFallback
                  ? 'Archived empirical Chiado audit baseline (live telemetry API currently unreachable; private keyper IPs scrubbed).'
                  : 'Live Chiado incident log and empirical B1 to B5 conversion audit (private keyper IPs scrubbed).'}
              </p>
            </div>
            <div className="btn-row">
              {isFallback ? (
                <StatusBadge
                  tone="warn"
                  label={`Offline Baseline (${openCount} archived)`}
                  icon="warn"
                />
              ) : (
                <StatusBadge
                  tone={openCount > 0 ? 'err' : 'ok'}
                  label={openCount > 0 ? `${openCount} Open Incident${openCount > 1 ? 's' : ''}` : '0 Open Incidents'}
                  icon={openCount > 0 ? 'err' : 'check'}
                />
              )}
              <a
                href={getSlaExportUrl('csv')}
                download="shutterpulse-sla-export.csv"
                className="btn btn-sm"
                aria-label="Download SLA CSV"
              >
                <Download size={13} aria-hidden="true" />
                <span>Export CSV</span>
              </a>
              <a
                href={getSlaExportUrl('json')}
                download="shutterpulse-sla-export.json"
                className="btn btn-sm"
                aria-label="Download SLA JSON"
              >
                <Download size={13} aria-hidden="true" />
                <span>Export JSON</span>
              </a>
            </div>
          </div>
          {isFallback && (
            <div className="fallback-strip" role="status" style={{ marginTop: '12px' }}>
              <span>
                Offline preview: live telemetry API unreachable, showing archived empirical blocker and incident records rather than live status.
              </span>
            </div>
          )}
        </div>
      </section>

      {/* 2. B1-B5 Empirical Audit Table */}
      <section className="band" aria-labelledby="bugs-table-heading">
        <div className="container">
          <div className="callout-head" style={{ marginBottom: '14px' }}>
            <div>
              <h2 id="bugs-table-heading" className="sub-heading">
                Verified Production Blockers &amp; Upstream PR Audit (B1 to B5)
              </h2>
              <p className="section-desc">
                {isFallback
                  ? 'Archived baseline snapshot; live 15m/1h checks resume automatically when connected to the Worker API.'
                  : 'Live 15m/1h verification; upstream HTTP 5xx renders Inconclusive rather than false-green.'}
              </p>
            </div>
          </div>

          <div className="table-region" tabIndex={0} role="region" aria-labelledby="bugs-table-heading">
            <table className="data-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>{isFallback ? 'Baseline Status' : 'Live Status'}</th>
                  <th>Blocker &amp; Root Cause</th>
                  <th>Affected Target</th>
                  <th>Upstream Reference</th>
                </tr>
              </thead>
              <tbody>
                {known_bugs.map((bug) => {
                  const badge = bugStatusBadge(bug, latestPulse, latestCanary, isFallback);
                  const copy = CONCISE_BUG_COPY[bug.id];
                  const b1NonStallKind = bug.id === 'B1' ? classifyNonStallB1Failure(latestCanary) : 'none';
                  const rowTitle =
                    b1NonStallKind === 'post-key' && latestCanary
                      ? `Key Released${latestCanary.key_release_delay_ms != null ? ` (${formatMs(latestCanary.key_release_delay_ms)})` : ''}, Local Failure at ${latestCanary.failed_stage}`
                      : b1NonStallKind === 'pre-key' && latestCanary
                        ? `Chiado Canary Failed Before Key Release (${latestCanary.failed_stage})`
                        : copy?.title ?? bug.title;
                  const rowSummary =
                    b1NonStallKind === 'post-key' && latestCanary
                      ? `Decryption key was released${latestCanary.key_release_delay_ms != null ? ` in ${formatMs(latestCanary.key_release_delay_ms)}` : ''}; local failure occurred at ${latestCanary.failed_stage}${latestCanary.sanitized_error ? ` (${latestCanary.sanitized_error})` : ''} rather than a key-release stall.`
                      : b1NonStallKind === 'pre-key' && latestCanary
                        ? `Latest canary failed at ${latestCanary.failed_stage}${latestCanary.sanitized_error ? ` (${latestCanary.sanitized_error})` : ''}; key-release stage was not reached.`
                        : copy?.summary ?? bug.summary;
                  const pillTone =
                    badge.tone === 'ok' ? 'ok' : badge.tone === 'warn' ? 'warn' : badge.tone === 'err' ? 'err' : 'neutral';
                  return (
                    <tr key={bug.id}>
                      <td data-label="ID">
                        <span className={`code-pill code-pill-${pillTone}`}>{bug.id}</span>
                      </td>
                      <td data-label="Live Status">
                        <StatusBadge tone={badge.tone} label={badge.label} />
                      </td>
                      <td data-label="Blocker & Root Cause">
                        <div style={{ fontWeight: 600, color: 'var(--ink-primary)', marginBottom: '2px' }}>
                          {rowTitle}
                        </div>
                        <div style={{ color: 'var(--ink-muted)', fontSize: 'var(--text-xs)' }} title={bug.summary}>
                          {rowSummary}
                        </div>
                      </td>
                      <td data-label="Affected Target">
                        <code
                          className="hex-wrap"
                          style={{ fontSize: 'var(--text-xs)', color: 'var(--ink-secondary)' }}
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
                              <span className="mono" style={{ fontSize: 'var(--text-xs)', color: 'var(--ink-muted)' }}>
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
        </div>
      </section>

      {/* 3. Automated Incident Timeline */}
      <section className="band" aria-labelledby="incidents-timeline-heading">
        <div className="container">
          <div className="callout-head" style={{ marginBottom: '12px' }}>
            <div>
              <h2 id="incidents-timeline-heading" className="sub-heading">
                Automated Incident Timeline
              </h2>
              <p className="section-desc">
                State-transition KV log with 14-day rollup (within 380 free writes/day budget).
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
              {filteredIncidents.map((inc, idx) => (
                <article
                  key={inc.id}
                  className="incident-row"
                  style={{ '--stagger': Math.min(idx, 12) } as CSSProperties}
                >
                  <div className="callout-head">
                    <div className="callout-title">
                      <StatusBadge
                        tone={
                          inc.status === 'resolved'
                            ? 'ok'
                            : inc.severity === 'critical'
                              ? 'err'
                              : inc.severity === 'warning'
                                ? 'warn'
                                : 'neutral'
                        }
                        label={
                          inc.status === 'open'
                            ? isFallback
                              ? `Baseline Open (${inc.severity})`
                              : `Open (${inc.severity})`
                            : 'Resolved'
                        }
                        icon={inc.status === 'resolved' ? 'check' : inc.severity === 'critical' ? 'err' : 'warn'}
                      />
                      <span>{inc.title}</span>
                    </div>
                    <StatusBadge tone="neutral" label={inc.subsystem} />
                  </div>

                  <p className="callout-body">{inc.summary}</p>

                  <div className="evidence-strip">
                    <span>
                      Opened <strong className="mono">{formatUtcTime(inc.opened_at)}</strong>
                    </span>
                    <span>
                      {inc.resolved_at
                        ? `Resolved ${formatUtcTime(inc.resolved_at)} (${formatDurationBetween(inc.opened_at, inc.resolved_at)})`
                        : `Ongoing ${formatDurationBetween(inc.opened_at, null)}`}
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
                      <span className="hex-wrap">
                        Identity {shortHash(inc.evidence.identity, 10, 6)}
                      </span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 4. Operational Safety Guarantees */}
      <section className="band-last" aria-labelledby="safety-arch-heading">
        <div className="container">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
            <ShieldCheck size={16} style={{ color: 'var(--ok-ink)' }} aria-hidden="true" />
            <h2 id="safety-arch-heading" className="sub-heading">
              Operational Safety &amp; Zero-Cost Architecture Guarantees
            </h2>
          </div>

          <div className="grid-2-wells">
            <div className="well">
              <strong style={{ fontSize: 'var(--text-sm)', color: 'var(--ink-primary)' }}>
                Worker CPU &amp; KV Budget Guard
              </strong>
              <p className="callout-body" style={{ fontSize: 'var(--text-xs)' }}>
                Under 2 ms Worker CPU (10 ms free cap) by running pure-JS BLS12-381 client-side and in Actions, keeping KV under 380 of 1,000 writes/day.
              </p>
            </div>
            <div className="well">
              <strong style={{ fontSize: 'var(--text-sm)', color: 'var(--ink-primary)' }}>
                Mainnet Quota &amp; Privacy Guard
              </strong>
              <p className="callout-body" style={{ fontSize: 'var(--text-xs)' }}>
                Zero Mainnet Shutter API calls (public RPC balance checks only), with RFC1918 keyper IPs redacted before KV persistence.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
