import { useMemo } from 'react';
import type { CanaryRunRecord, PulseSnapshot } from '../types';
import { formatShortClock } from '../lib/format';

interface LatencyChartProps {
  pulseHistory: PulseSnapshot[];
  canaryHistory: CanaryRunRecord[];
}

export function LatencyChart({ pulseHistory, canaryHistory }: LatencyChartProps) {
  const chartData = useMemo(() => {
    const points = pulseHistory.map((snap) => {
      const getData = snap.probes.find((p) => p.id === 'chiado_get_data');
      const compile = snap.probes.find((p) => p.id === 'chiado_event_compile_valid');
      return {
        tsMs: Date.parse(snap.timestamp),
        clock: formatShortClock(snap.timestamp),
        getDataMs: getData && Number.isFinite(getData.latency_ms) ? getData.latency_ms : null,
        compileMs: compile && Number.isFinite(compile.latency_ms) ? compile.latency_ms : null,
      };
    });

    const allVals: number[] = [];
    for (const pt of points) {
      if (pt.getDataMs != null) allVals.push(pt.getDataMs);
      if (pt.compileMs != null) allVals.push(pt.compileMs);
    }

    const rawMax = allVals.length > 0 ? Math.max(...allVals) : 600;
    const maxY = Math.max(200, Math.ceil(rawMax / 100) * 100);
    return { points, maxY };
  }, [pulseHistory]);

  if (chartData.points.length === 0) {
    return (
      <div className="chart-scroll">
        <p style={{ color: 'var(--ink-muted)', fontSize: '13px' }}>
          No 24-hour probe history recorded yet. Trigger a lightweight probe or wait for the 15-minute Worker cron to populate latency telemetry.
        </p>
      </div>
    );
  }

  const width = 760;
  const height = 228;
  const padLeft = 60;
  const padRight = 22;
  const padTop = 18;
  const padBottom = 42;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const count = chartData.points.length;
  const xForIndex = (i: number) =>
    count <= 1 ? padLeft + plotW / 2 : padLeft + (i / (count - 1)) * plotW;
  const yForValue = (val: number) =>
    padTop + plotH - Math.min(1, Math.max(0, val / chartData.maxY)) * plotH;

  const buildPath = (getter: (pt: (typeof chartData.points)[number]) => number | null) => {
    const segments: string[] = [];
    chartData.points.forEach((pt, idx) => {
      const v = getter(pt);
      if (v == null) return;
      const x = xForIndex(idx).toFixed(1);
      const y = yForValue(v).toFixed(1);
      segments.push(`${segments.length === 0 ? 'M' : 'L'}${x},${y}`);
    });
    return segments.join(' ');
  };

  const getDataPath = buildPath((p) => p.getDataMs);
  const compilePath = buildPath((p) => p.compileMs);

  const yTicks = [0, Math.round(chartData.maxY / 2), chartData.maxY];

  // Select up to 6 evenly spaced X-axis clock ticks so 12px labels never collide
  const labelIndices: number[] = [];
  const tickCount = Math.min(6, count);
  if (count === 1) {
    labelIndices.push(0);
  } else {
    for (let t = 0; t < tickCount; t++) {
      const idx = Math.round((t / (tickCount - 1)) * (count - 1));
      if (!labelIndices.includes(idx)) labelIndices.push(idx);
    }
  }

  // Map canary runs onto the chart time span
  const minTs = chartData.points[0]?.tsMs ?? 0;
  const maxTs = chartData.points[count - 1]?.tsMs ?? minTs;
  const spanTs = Math.max(1, maxTs - minTs);

  const canaryMarkers = canaryHistory
    .map((run) => {
      const ts = Date.parse(run.timestamp);
      if (!Number.isFinite(ts)) return null;
      const ratio = count <= 1 ? 0.5 : Math.min(1, Math.max(0, (ts - minTs) / spanTs));
      return {
        run,
        x: padLeft + ratio * plotW,
      };
    })
    .filter((m): m is { run: CanaryRunRecord; x: number } => m !== null);

  return (
    <div className="chart-scroll" tabIndex={0} role="region" aria-label="24-hour Chiado endpoint probe latency chart">
      <div className="chart-legend">
        <span className="legend-item">
          <span className="legend-swatch" style={{ backgroundColor: 'var(--accent-ink)' }} />
          <span>/time/get_data_for_encryption (ms)</span>
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ backgroundColor: 'var(--ok-dot)' }} />
          <span>/event/compile_trigger_definition (ms)</span>
        </span>
        <span className="legend-item">
          <span className="legend-dot" style={{ backgroundColor: 'var(--ok-dot)' }} />
          <span>Canary Pass</span>
        </span>
        <span className="legend-item">
          <span className="legend-dot" style={{ backgroundColor: 'var(--err-dot)' }} />
          <span>Canary Stalled / Failed</span>
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', minWidth: '580px', height: 'auto', display: 'block' }}
        role="img"
        aria-label="24-hour probe latency time series for Shutter API Chiado endpoints and E2E canary markers"
      >
        <title>Shutter API Chiado 24-Hour Probe Latency and Canary Timeline</title>

        {/* Horizontal gridlines & Y ticks (>= 12px) */}
        {yTicks.map((tick) => {
          const y = yForValue(tick);
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="var(--border-subtle)"
                strokeWidth="1"
                strokeDasharray={tick === 0 ? undefined : '4 4'}
              />
              <text
                x={padLeft - 10}
                y={y + 4}
                textAnchor="end"
                fill="var(--ink-muted)"
                fontSize="12"
                fontFamily="var(--font-mono)"
              >
                {tick}ms
              </text>
            </g>
          );
        })}

        {/* Latency polylines */}
        {compilePath && (
          <path
            d={compilePath}
            fill="none"
            stroke="var(--ok-dot)"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}
        {getDataPath && (
          <path
            d={getDataPath}
            fill="none"
            stroke="var(--accent-ink)"
            strokeWidth="2.25"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {/* Data points */}
        {chartData.points.map((pt, idx) => (
          <g key={`${pt.tsMs}-${idx}`}>
            {pt.getDataMs != null && (
              <circle
                cx={xForIndex(idx)}
                cy={yForValue(pt.getDataMs)}
                r="3.2"
                fill="var(--accent-ink)"
              >
                <title>{`${pt.clock} UTC — get_data_for_encryption: ${pt.getDataMs} ms`}</title>
              </circle>
            )}
            {pt.compileMs != null && (
              <circle
                cx={xForIndex(idx)}
                cy={yForValue(pt.compileMs)}
                r="2.8"
                fill="var(--ok-dot)"
              >
                <title>{`${pt.clock} UTC — compile_trigger_definition: ${pt.compileMs} ms`}</title>
              </circle>
            )}
          </g>
        ))}

        {/* Canary markers along baseline */}
        {canaryMarkers.map(({ run, x }) => (
          <g key={run.run_id} transform={`translate(${x.toFixed(1)}, ${padTop + plotH})`}>
            <circle
              cx="0"
              cy="0"
              r="5.5"
              fill={run.pass ? 'var(--ok-dot)' : 'var(--err-dot)'}
              stroke="var(--bg-code)"
              strokeWidth="2"
            >
              <title>
                {`${run.run_id} (${run.pass ? 'PASS' : `FAILED at ${run.failed_stage ?? 'unknown'}`})`}
              </title>
            </circle>
          </g>
        ))}

        {/* X-axis clock ticks (>= 12px) */}
        {labelIndices.map((idx) => {
          const pt = chartData.points[idx];
          if (!pt) return null;
          return (
            <text
              key={`x-${idx}`}
              x={xForIndex(idx)}
              y={height - 10}
              textAnchor="middle"
              fill="var(--ink-muted)"
              fontSize="12"
              fontFamily="var(--font-mono)"
            >
              {pt.clock}
            </text>
          );
        })}
      </svg>
    </div>
  );
}
