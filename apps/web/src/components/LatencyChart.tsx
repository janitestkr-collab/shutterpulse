import { useId, useMemo, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import {
  CHIADO_BOOTNODE_OUTAGE_WINDOW,
  SHUTTER_MAINNET_REVEAL_BENCHMARK,
  SHUTTER_NETWORKS,
  classifyRevealDelay,
  computeCanaryRecoveryStats,
  isChiadoBootnodeOutageStall,
} from '@shutterpulse/shared';
import type { CanaryRunRecord, PulseSnapshot } from '../types';
import { formatExactMs, formatMs, formatShortClock, shortHash } from '../lib/format';
import { StatusBadge } from './StatusBadge';

interface LatencyChartProps {
  pulseHistory: PulseSnapshot[];
  canaryHistory: CanaryRunRecord[];
  selectedCanaryId?: string | null;
  onSelectCanary?: (runId: string | null) => void;
}

interface ChartZone {
  id: string;
  pass: boolean;
  startX: number;
  endX: number;
  count: number;
  medianReleaseMs: number | null;
  allKey404: boolean;
  bootnodeOutageCount: number;
  allBootnodeOutage: boolean;
  allPostRecovery: boolean;
  failedStages: string[];
}

function isKeyRelease404(run: CanaryRunRecord): boolean {
  return (
    !run.pass &&
    run.failed_stage === 'poll_decryption_key' &&
    (run.sanitized_error ? /\b404\b/i.test(run.sanitized_error) : run.poll_attempts > 0)
  );
}

function formatCanaryFailureLabel(run: CanaryRunRecord): string {
  if (run.failed_stage === 'poll_decryption_key') {
    return 'Stalled (poll_decryption_key)';
  }
  return `Failed (${run.failed_stage ?? 'error'})`;
}

function formatCanaryFailureDetail(run: CanaryRunRecord): string {
  if (isKeyRelease404(run)) {
    return `${run.poll_attempts} polls (HTTP 404)`;
  }
  if (run.failed_stage === 'poll_decryption_key') {
    const detail = run.sanitized_error ? run.sanitized_error.slice(0, 48) : 'key release stalled';
    return `${run.poll_attempts} polls (${detail})`;
  }
  const detail = run.sanitized_error ? run.sanitized_error.slice(0, 48) : 'stage error';
  return `${run.failed_stage ?? 'canary'} failed (${detail})`;
}

function medianOf(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function formatAxisTick(tsMs: number, multiDay: boolean): string {
  const d = new Date(tsMs);
  if (!Number.isFinite(tsMs)) return '-';
  if (multiDay) {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[d.getUTCMonth()]} ${d.getUTCDate()}`;
  }
  return formatShortClock(d.toISOString());
}

export function LatencyChart({
  pulseHistory,
  canaryHistory,
  selectedCanaryId = null,
  onSelectCanary,
}: LatencyChartProps) {
  const uid = useId().replace(/:/g, '');
  const [hoveredCanaryId, setHoveredCanaryId] = useState<string | null>(null);

  const width = 960;
  const height = 176;
  const padLeft = 8;
  const padRight = 8;
  const padTop = 10;
  const padBottom = 10;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const model = useMemo(() => {
    const pulsePoints = pulseHistory
      .map((snap) => {
        const tsMs = Date.parse(snap.timestamp);
        const getData = snap.probes.find((p) => p.id === 'chiado_get_data');
        const compile = snap.probes.find((p) => p.id === 'chiado_event_compile_valid');
        return {
          tsMs,
          getDataMs: getData && Number.isFinite(getData.latency_ms) ? getData.latency_ms : null,
          compileMs: compile && Number.isFinite(compile.latency_ms) ? compile.latency_ms : null,
        };
      })
      .filter((p) => Number.isFinite(p.tsMs))
      .sort((a, b) => a.tsMs - b.tsMs);

    const canaries = canaryHistory
      .map((run, idx) => ({
        run,
        index: idx + 1,
        tsMs: Date.parse(run.timestamp),
      }))
      .filter((c) => Number.isFinite(c.tsMs))
      .sort((a, b) => a.tsMs - b.tsMs);

    const allTs = [...pulsePoints.map((p) => p.tsMs), ...canaries.map((c) => c.tsMs)];
    const minTs = allTs.length > 0 ? Math.min(...allTs) : 0;
    const maxTs = allTs.length > 0 ? Math.max(...allTs) : minTs + 1;
    const spanTs = Math.max(60_000, maxTs - minTs);
    const multiDay = spanTs > 36 * 3600 * 1000;

    const getDataVals = pulsePoints
      .map((p) => p.getDataMs)
      .filter((v): v is number => v != null);
    const allVals = [
      ...getDataVals,
      ...pulsePoints.map((p) => p.compileMs).filter((v): v is number => v != null),
    ];
    const rawMax = allVals.length > 0 ? Math.max(...allVals) : 600;
    const maxY = Math.max(200, Math.ceil((rawMax * 1.18) / 100) * 100);
    const medianGetData = medianOf(getDataVals);

    const xForTs = (ts: number) => padLeft + ((ts - minTs) / spanTs) * plotW;
    const yForVal = (val: number) =>
      padTop + plotH - Math.min(1, Math.max(0, val / maxY)) * plotH;

    // Build Vercel-style stepped SVG line + area path for get_data_for_encryption
    const validGetData = pulsePoints.filter((p) => p.getDataMs != null);
    let stepLine = '';
    let stepArea = '';
    const baseLineY = padTop + plotH;

    if (validGetData.length === 1) {
      const y = yForVal(validGetData[0]!.getDataMs!).toFixed(1);
      stepLine = `M${padLeft},${y} H${(padLeft + plotW).toFixed(1)}`;
      stepArea = `${stepLine} V${baseLineY} H${padLeft} Z`;
    } else if (validGetData.length > 1) {
      const segs: string[] = [];
      validGetData.forEach((pt, idx) => {
        const x = xForTs(pt.tsMs).toFixed(1);
        const y = yForVal(pt.getDataMs!).toFixed(1);
        if (idx === 0) {
          segs.push(`M${padLeft.toFixed(1)},${y} H${x}`);
        } else {
          segs.push(`H${x} V${y}`);
        }
      });
      const lastY = yForVal(validGetData[validGetData.length - 1]!.getDataMs!).toFixed(1);
      segs.push(`H${(padLeft + plotW).toFixed(1)}`);
      stepLine = segs.join(' ');
      stepArea = `${stepLine} V${baseLineY} H${padLeft.toFixed(1)} V${yForVal(validGetData[0]!.getDataMs!).toFixed(1)} Z`;
      void lastY;
    }

    // Secondary thin stepped path for compile_trigger_definition
    const validCompile = pulsePoints.filter((p) => p.compileMs != null);
    let compileStepLine = '';
    if (validCompile.length > 1) {
      const segs: string[] = [];
      validCompile.forEach((pt, idx) => {
        const x = xForTs(pt.tsMs).toFixed(1);
        const y = yForVal(pt.compileMs!).toFixed(1);
        if (idx === 0) {
          segs.push(`M${padLeft.toFixed(1)},${y} H${x}`);
        } else {
          segs.push(`H${x} V${y}`);
        }
      });
      segs.push(`H${(padLeft + plotW).toFixed(1)}`);
      compileStepLine = segs.join(' ');
    }

    // Group chronological canaries into contiguous pass vs stall telemetry windows
    const zones: ChartZone[] = [];
    if (canaries.length === 0) {
      zones.push({
        id: 'zone-all-ok',
        pass: true,
        startX: padLeft,
        endX: padLeft + plotW,
        count: 0,
        medianReleaseMs: null,
        allKey404: false,
        bootnodeOutageCount: 0,
        allBootnodeOutage: false,
        allPostRecovery: false,
        failedStages: [],
      });
    } else {
      type RawGroup = { pass: boolean; items: typeof canaries };
      const groups: RawGroup[] = [];
      for (const c of canaries) {
        const prev = groups[groups.length - 1];
        if (prev && prev.pass === c.run.pass) {
          prev.items.push(c);
        } else {
          groups.push({ pass: c.run.pass, items: [c] });
        }
      }

      groups.forEach((g, gIdx) => {
        const prevGroup = gIdx > 0 ? groups[gIdx - 1] : null;
        const nextGroup = gIdx < groups.length - 1 ? groups[gIdx + 1] : null;

        const startX =
          prevGroup == null
            ? padLeft
            : (xForTs(prevGroup.items[prevGroup.items.length - 1]!.tsMs) +
                xForTs(g.items[0]!.tsMs)) /
              2;

        const endX =
          nextGroup == null
            ? padLeft + plotW
            : (xForTs(g.items[g.items.length - 1]!.tsMs) +
                xForTs(nextGroup.items[0]!.tsMs)) /
              2;

        const releaseTimes = g.items
          .map((it) => it.run.key_release_delay_ms)
          .filter((v): v is number => v != null && Number.isFinite(v));

        const allKey404 = !g.pass && g.items.every((it) => isKeyRelease404(it.run));
        const bootnodeOutageCount = g.items.filter((it) =>
          isChiadoBootnodeOutageStall(it.run),
        ).length;
        const allBootnodeOutage =
          !g.pass && g.items.length > 0 && bootnodeOutageCount === g.items.length;
        const allPostRecovery =
          g.pass &&
          g.items.length > 0 &&
          g.items.every((it) => it.tsMs > CHIADO_BOOTNODE_OUTAGE_WINDOW.endMs);
        const failedStages = Array.from(
          new Set(g.items.filter((it) => !it.run.pass).map((it) => it.run.failed_stage ?? 'error')),
        );

        zones.push({
          id: `zone-${gIdx}`,
          pass: g.pass,
          startX,
          endX,
          count: g.items.length,
          medianReleaseMs: medianOf(releaseTimes),
          allKey404,
          bootnodeOutageCount,
          allBootnodeOutage,
          allPostRecovery,
          failedStages,
        });
      });
    }

    // Map canary markers onto the stepped line height for crisp alignment
    const markers = canaries.map((c) => {
      const x = xForTs(c.tsMs);
      let nearestVal = rawMax * 0.45;
      let bestDist = Infinity;
      for (const pt of validGetData) {
        const d = Math.abs(pt.tsMs - c.tsMs);
        if (d < bestDist) {
          bestDist = d;
          nearestVal = pt.getDataMs!;
        }
      }
      return {
        ...c,
        x,
        y: yForVal(nearestVal),
        xPct: ((x - padLeft) / plotW) * 100,
      };
    });

    // Generate 5 evenly spaced X ticks
    const xTicks = Array.from({ length: 5 }, (_, i) => {
      const ratio = i / 4;
      const ts = minTs + ratio * spanTs;
      return {
        x: padLeft + ratio * plotW,
        label: formatAxisTick(ts, multiDay),
      };
    });

    const hasBootnodeOutageZone = zones.some((z) => z.bootnodeOutageCount > 0);
    const recoveryStats = computeCanaryRecoveryStats(canaryHistory);

    return {
      pulsePoints,
      markers,
      zones,
      hasBootnodeOutageZone,
      recoveryStats,
      maxY,
      medianGetData,
      stepLine,
      stepArea,
      compileStepLine,
      xTicks,
      totalCanaries: canaries.length,
    };
  }, [pulseHistory, canaryHistory, padLeft, padTop, plotW, plotH]);

  if (model.pulsePoints.length === 0 && model.markers.length === 0) {
    return (
      <div className="telemetry-chart-shell">
        <span className="sub-heading">Canary Key Release &amp; Endpoint Telemetry</span>
        <p style={{ color: 'var(--ink-muted)', fontSize: 'var(--text-xs)' }}>
          No probe or canary telemetry recorded yet. Click Run Live Probe to populate this chart.
        </p>
      </div>
    );
  }

  const activeMarker =
    model.markers.find((m) => m.run.run_id === hoveredCanaryId) ??
    model.markers.find((m) => m.run.run_id === selectedCanaryId) ??
    model.markers[model.markers.length - 1] ??
    null;

  const tooltipLeftPct = activeMarker
    ? Math.min(62, Math.max(4, activeMarker.xPct - 14))
    : 50;

  const yTicks = [0, Math.round(model.maxY / 2), model.maxY];

  return (
    <div
      className="telemetry-chart-shell"
      role="region"
      aria-label="Chiado stepped endpoint latency and canary key release timeline"
    >
      <div className="telemetry-chart-head">
        <div className="track-title-group">
          <h2 className="track-title">Canary Key Release &amp; Endpoint Telemetry</h2>
          <span className="track-endpoint">
            {model.medianGetData != null ? `${formatMs(model.medianGetData)} median API latency` : 'Live Chiado stream'}
          </span>
        </div>

        <div className="telemetry-legend-pill" aria-label="Telemetry status legend">
          <span className="telemetry-legend-seg">
            <span className="legend-swatch-dot ok" aria-hidden="true" />
            <span>2xx / Decrypted</span>
          </span>
          <span className="telemetry-legend-seg">
            <span className="legend-swatch-dot err" aria-hidden="true" />
            <span>Key Stall / Failure</span>
          </span>
          <span className="telemetry-legend-seg">
            <span className="legend-swatch-dot warn" aria-hidden="true" />
            <span>Compile Baseline</span>
          </span>
        </div>
      </div>

      {/* True >=12px HTML zone labels (immune to mobile SVG scale-down) */}
      <div className="telemetry-zones-bar" aria-label="Telemetry window summary">
        {model.zones.map((z) => {
          const isStall = !z.pass;
          const zoneLabel = isStall
            ? z.allBootnodeOutage
              ? `${CHIADO_BOOTNODE_OUTAGE_WINDOW.label} (${z.count}/${model.totalCanaries} stalled, ${CHIADO_BOOTNODE_OUTAGE_WINDOW.forumRef})`
              : z.allKey404
                ? `404 /api/time/get_decryption_key (${z.count}/${model.totalCanaries} stalled${
                    z.bootnodeOutageCount > 0 ? `, ${z.bootnodeOutageCount} in Dec 7-11 outage` : ''
                  })`
                : `Canary failure: ${z.failedStages.join(', ')} (${z.count}/${model.totalCanaries})`
            : z.count > 0 &&
                z.allPostRecovery &&
                model.hasBootnodeOutageZone &&
                model.recoveryStats.postRecoveryTotal > 0 &&
                z.count === model.recoveryStats.postRecoveryPassCount &&
                model.recoveryStats.postRecoveryPassCount === model.recoveryStats.postRecoveryTotal
              ? `Post-recovery: ${model.recoveryStats.postRecoveryPassCount}/${model.recoveryStats.postRecoveryTotal} decrypted${z.medianReleaseMs != null ? ` (${formatMs(z.medianReleaseMs)} median)` : ''}`
              : z.count > 0
                ? `${z.count}/${model.totalCanaries} decrypted${z.medianReleaseMs != null ? ` (${formatMs(z.medianReleaseMs)} median)` : ''}`
                : 'Healthy API baseline';
          return (
            <span key={`lbl-${z.id}`} className={isStall ? 'zone-label-err' : 'zone-label-ok'}>
              {zoneLabel}
            </span>
          );
        })}
      </div>

      <div
        className="telemetry-svg-stage"
        onMouseLeave={() => setHoveredCanaryId(null)}
      >
        <div className="telemetry-plot-grid">
          <div className="telemetry-y-axis" aria-hidden="true">
            {[...yTicks].reverse().map((tick) => (
              <span key={tick}>{tick}ms</span>
            ))}
          </div>

          <div className="telemetry-plot-canvas">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              style={{ width: '100%', height: 'auto', display: 'block' }}
              role="img"
              aria-label="Stepped Chiado endpoint latency chart with shaded canary stall and decrypted windows"
            >
              <title>Shutter API Chiado stepped telemetry and canary release windows</title>

              <defs>
                <linearGradient id={`grad-ok-${uid}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--ok-solid)" stopOpacity="0.16" />
                  <stop offset="100%" stopColor="var(--ok-solid)" stopOpacity="0.01" />
                </linearGradient>
                <linearGradient id={`grad-err-${uid}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--err-solid)" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="var(--err-solid)" stopOpacity="0.01" />
                </linearGradient>
                <pattern
                  id={`hatch-outage-${uid}`}
                  width="8"
                  height="8"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="8"
                    stroke="var(--err-solid)"
                    strokeOpacity="0.14"
                    strokeWidth="1.5"
                  />
                </pattern>

                {model.zones.map((z) => (
                  <clipPath key={z.id} id={`${uid}-${z.id}`}>
                    <rect
                      x={z.startX.toFixed(1)}
                      y={padTop - 4}
                      width={Math.max(0, z.endX - z.startX).toFixed(1)}
                      height={plotH + 8}
                    />
                  </clipPath>
                ))}
              </defs>

              {/* Horizontal reference gridlines */}
              {yTicks.map((tick) => {
                const y = padTop + plotH - (tick / model.maxY) * plotH;
                return (
                  <line
                    key={tick}
                    x1={padLeft}
                    x2={width - padRight}
                    y1={y}
                    y2={y}
                    stroke="var(--border-hairline)"
                    strokeWidth="1"
                  />
                );
              })}

              {/* Shaded Failure/Stall Window (crimson) vs Recovered / Decrypted Zone (emerald) */}
              {model.zones.map((z, idx) => {
                const zoneW = Math.max(0, z.endX - z.startX);
                const isStall = !z.pass;
                return (
                  <g key={z.id}>
                    <rect
                      x={z.startX.toFixed(1)}
                      y={padTop}
                      width={zoneW.toFixed(1)}
                      height={plotH}
                      fill={isStall ? 'var(--chart-err-tint)' : 'var(--chart-ok-tint)'}
                    />
                    {z.allBootnodeOutage && (
                      <rect
                        x={z.startX.toFixed(1)}
                        y={padTop}
                        width={zoneW.toFixed(1)}
                        height={plotH}
                        fill={`url(#hatch-outage-${uid})`}
                      />
                    )}
                    {idx > 0 && (
                      <line
                        x1={z.startX.toFixed(1)}
                        x2={z.startX.toFixed(1)}
                        y1={padTop}
                        y2={padTop + plotH}
                        stroke={isStall ? 'var(--err-solid)' : 'var(--ok-solid)'}
                        strokeOpacity="0.55"
                        strokeWidth="1.25"
                        strokeDasharray="4 4"
                      />
                    )}
                  </g>
                );
              })}

              {/* Secondary compile_trigger_definition stepped baseline */}
              {model.compileStepLine && (
                <path
                  d={model.compileStepLine}
                  fill="none"
                  stroke="var(--warn-solid)"
                  strokeOpacity="0.5"
                  strokeWidth="1.25"
                  strokeDasharray="3 3"
                  strokeLinejoin="miter"
                />
              )}

              {/* Zone-clipped stepped telemetry area + line */}
              {model.stepLine &&
                model.zones.map((z) => (
                  <g key={`curve-${z.id}`} clipPath={`url(#${uid}-${z.id})`}>
                    <path
                      d={model.stepArea}
                      fill={`url(#${z.pass ? `grad-ok-${uid}` : `grad-err-${uid}`})`}
                    />
                    <path
                      d={model.stepLine}
                      fill="none"
                      stroke={z.pass ? 'var(--ok-solid)' : 'var(--err-solid)'}
                      strokeWidth="2"
                      strokeLinejoin="miter"
                    />
                  </g>
                ))}

              {/* Interactive Canary Release Markers */}
              {model.markers.map((m) => {
                const isActive = activeMarker?.run.run_id === m.run.run_id;
                const fill = m.run.pass ? 'var(--ok-solid)' : 'var(--err-solid)';
                return (
                  <g
                    key={m.run.run_id}
                    className="telemetry-marker-btn"
                    role="button"
                    tabIndex={0}
                    aria-label={`Canary #${String(m.index).padStart(2, '0')} ${m.run.pass ? 'verified' : formatCanaryFailureLabel(m.run)}`}
                    onMouseEnter={() => setHoveredCanaryId(m.run.run_id)}
                    onFocus={() => setHoveredCanaryId(m.run.run_id)}
                    onClick={() =>
                      onSelectCanary?.(selectedCanaryId === m.run.run_id ? null : m.run.run_id)
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectCanary?.(selectedCanaryId === m.run.run_id ? null : m.run.run_id);
                      }
                    }}
                  >
                    {isActive && (
                      <circle
                        cx={m.x.toFixed(1)}
                        cy={m.y.toFixed(1)}
                        r="10"
                        fill={fill}
                        fillOpacity="0.18"
                      />
                    )}
                    <circle
                      cx={m.x.toFixed(1)}
                      cy={m.y.toFixed(1)}
                      r={isActive ? '5.5' : '4.5'}
                      fill={fill}
                      stroke="var(--bg-canvas)"
                      strokeWidth="2"
                    />
                  </g>
                );
              })}
            </svg>

            <div className="telemetry-x-axis" aria-hidden="true">
              {model.xTicks.map((t, idx) => (
                <span
                  key={`xtick-${idx}`}
                  className={idx === 1 || idx === 3 ? 'x-tick-mid' : undefined}
                >
                  {t.label}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Interactive Hover / Selected Floating Tooltip Card */}
        {activeMarker && (
          <div
            className="telemetry-tooltip"
            style={{ left: `${tooltipLeftPct.toFixed(1)}%` }}
            role="status"
            aria-live="polite"
          >
            <div className="telemetry-tooltip-head">
              <span>
                Canary #{String(activeMarker.index).padStart(2, '0')}
              </span>
              <StatusBadge
                tone={activeMarker.run.pass ? 'ok' : 'err'}
                label={
                  activeMarker.run.pass
                    ? 'Verified'
                    : formatCanaryFailureLabel(activeMarker.run)
                }
              />
            </div>

            <div className="telemetry-tooltip-meta">
              {activeMarker.run.pass ? (
                <>
                  <span>
                    <strong>{formatMs(activeMarker.run.key_release_delay_ms)}</strong> release
                  </span>
                  <span>
                    <strong>{formatExactMs(activeMarker.run.local_decrypt_ms)}</strong> local decrypt
                  </span>
                </>
              ) : (
                <>
                  <span>
                    <strong>{formatCanaryFailureDetail(activeMarker.run)}</strong>
                  </span>
                  {activeMarker.run.local_encrypt_ms != null && (
                    <span>
                      <strong>{formatExactMs(activeMarker.run.local_encrypt_ms)}</strong> local encrypt
                    </span>
                  )}
                </>
              )}
            </div>

            {isChiadoBootnodeOutageStall(activeMarker.run) && (
              <div className="telemetry-tooltip-note">
                Confirmed {CHIADO_BOOTNODE_OUTAGE_WINDOW.label} (
                <a
                  href={CHIADO_BOOTNODE_OUTAGE_WINDOW.forumUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  {CHIADO_BOOTNODE_OUTAGE_WINDOW.forumRef}
                </a>
                )
              </div>
            )}

            {activeMarker.run.pass &&
              activeMarker.run.key_release_delay_ms != null &&
              classifyRevealDelay(activeMarker.run.key_release_delay_ms, { keyReleased: true })
                .exceedsThreshold && (
                <div className="telemetry-tooltip-note tone-warn">
                  Exceeded 30s UX delay threshold ({formatMs(activeMarker.run.key_release_delay_ms)})
                </div>
              )}

            {activeMarker.run.tx_hash && (
              <a
                href={`${SHUTTER_NETWORKS.chiado.explorerTxBase}${activeMarker.run.tx_hash}`}
                target="_blank"
                rel="noreferrer"
                className="evidence-link"
              >
                <span>Tx {shortHash(activeMarker.run.tx_hash, 10, 6)}</span>
                <ExternalLink size={11} aria-hidden="true" />
              </a>
            )}
          </div>
        )}
      </div>

      {/* Shutter Core 30-Second Reveal Delay Operational Guidance Strip */}
      <div
        className="reveal-threshold-strip"
        role="note"
        aria-label="Shutter core 30-second reveal delay UX threshold"
      >
        <div className="reveal-threshold-main">
          <span className="code-pill code-pill-neutral">30s UX Rule</span>
          <span className="reveal-threshold-copy">
            Show a reveal delay notice after <strong>30s</strong> (30,000 ms). Mainnet 26h baseline: 6.4s median, 14.8s max.
          </span>
        </div>
        <div className="reveal-threshold-meta">
          <span
            className={`mono tabular ${
              model.recoveryStats.exceededRevealThresholdCount > 0 ? 'tone-warn' : 'tone-ok'
            }`}
          >
            {model.recoveryStats.cumulativePassCount > 0
              ? `${model.recoveryStats.exceededRevealThresholdCount}/${model.recoveryStats.cumulativePassCount} runs >30s${
                  model.recoveryStats.maxObservedReleaseDelayMs != null
                    ? ` (max ${formatMs(model.recoveryStats.maxObservedReleaseDelayMs)})`
                    : ''
                }`
              : '30,000 ms threshold active'}
          </span>
          <a
            href={SHUTTER_MAINNET_REVEAL_BENCHMARK.forumUrl}
            target="_blank"
            rel="noreferrer"
            className="evidence-link"
          >
            <span>{SHUTTER_MAINNET_REVEAL_BENCHMARK.forumRef}</span>
            <ExternalLink size={11} aria-hidden="true" />
          </a>
          <a
            href={SHUTTER_MAINNET_REVEAL_BENCHMARK.issueUrl}
            target="_blank"
            rel="noreferrer"
            className="evidence-link"
          >
            <span>{SHUTTER_MAINNET_REVEAL_BENCHMARK.issueRef}</span>
            <ExternalLink size={11} aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}
