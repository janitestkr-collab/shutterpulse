import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bug,
  Check,
  CheckCircle2,
  Copy,
  Play,
  Wand2,
} from 'lucide-react';
import {
  SHUTTER_NETWORKS,
  validateEventTrigger,
  type EventPreflightResult,
} from '@shutterpulse/shared';
import type { EventPreflightRequestBody, LiveCompileResult } from '../types';
import { callEventPreflight } from '../lib/api';
import { EVENT_STUDIO_PRESETS, type EventStudioPreset } from '../lib/fixtures';
import { copyToClipboard, formatMs } from '../lib/format';
import { CodeBlock, type CodeSnippetTab } from './CodeBlock';
import { StatusBadge } from './StatusBadge';

function parseEditorJson(raw: string): { value: EventPreflightRequestBody | null; parseError: string | null } {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { value: null, parseError: 'Payload must be a JSON object with contract, eventSig, and arguments.' };
    }
    return { value: parsed as EventPreflightRequestBody, parseError: null };
  } catch (err) {
    return {
      value: null,
      parseError: err instanceof Error ? err.message : 'Invalid JSON syntax.',
    };
  }
}

export function EventStudioTab() {
  const [selectedPresetId, setSelectedPresetId] = useState<EventStudioPreset['id']>('readme-broken');
  const [autoFixedPresetId, setAutoFixedPresetId] = useState<EventStudioPreset['id'] | null>(null);
  const [rawJson, setRawJson] = useState<string>(EVENT_STUDIO_PRESETS[0]!.rawJson);
  const [compiling, setCompiling] = useState(false);
  const [compileVia, setCompileVia] = useState<'worker' | 'direct-chiado' | null>(null);
  const [compileResult, setCompileResult] = useState<LiveCompileResult | null>(null);
  const [b2DemoMode, setB2DemoMode] = useState(false);
  const [copiedHex, setCopiedHex] = useState(false);

  const editorParsed = useMemo(() => parseEditorJson(rawJson), [rawJson]);

  const validation: EventPreflightResult | null = useMemo(() => {
    if (!editorParsed.value) return null;
    return validateEventTrigger(editorParsed.value);
  }, [editorParsed.value]);

  function handleSelectPreset(preset: EventStudioPreset) {
    setSelectedPresetId(preset.id);
    setAutoFixedPresetId(null);
    setRawJson(preset.rawJson);
    setCompileResult(null);
    setB2DemoMode(false);
  }

  function handleAutoFixAll() {
    if (!validation?.fixedPayload) return;
    setRawJson(JSON.stringify(validation.fixedPayload, null, 2));
    setAutoFixedPresetId(selectedPresetId);
    setCompileResult(null);
    setB2DemoMode(false);
  }

  async function handleLiveCompile(options: { forceBrokenB2?: boolean } = {}) {
    if (compiling) return;
    setCompiling(true);
    setCompileResult(null);
    setB2DemoMode(Boolean(options.forceBrokenB2));

    try {
      const payloadToSend: EventPreflightRequestBody = options.forceBrokenB2
        ? (JSON.parse(EVENT_STUDIO_PRESETS[0]!.rawJson) as EventPreflightRequestBody)
        : editorParsed.value ?? {};

      const { via, data } = await callEventPreflight({
        ...payloadToSend,
        compile: true,
        useAutoFixed: false,
      });

      setCompileVia(via);
      setCompileResult(data.compile_result);
    } finally {
      setCompiling(false);
    }
  }

  async function handleCopyTriggerDef(hex: string) {
    const ok = await copyToClipboard(hex);
    if (ok) {
      setCopiedHex(true);
      window.setTimeout(() => setCopiedHex(false), 1600);
    }
  }

  const snippetPayload = validation?.fixedPayload ?? editorParsed.value;
  const snippetJson = JSON.stringify(
    snippetPayload ?? {
      contract: '0x3465a347342B72BCf800aBf814324ba4a803c32b',
      eventSig: 'event Transfer(address indexed from, address indexed to, uint256 amount)',
      arguments: [{ name: 'amount', op: 'gte', number: '25433' }],
    },
    null,
    2,
  );

  const codeTabs = useMemo<CodeSnippetTab[]>(() => {
    const escapedSingle = snippetJson.replace(/'/g, "'\\''");
    return [
      {
        id: 'curl',
        label: 'cURL (Validated Compile)',
        code: `# Note: /api/event/compile_trigger_definition returns { "trigger_definition": "0x..." }
# at the top level (no "message" wrapper!).
curl -sS -X POST "${SHUTTER_NETWORKS.chiado.apiBase}/event/compile_trigger_definition" \\
  -H "Content-Type: application/json" \\
  -d '${escapedSingle}' | jq .`,
      },
      {
        id: 'ts',
        label: 'TypeScript (B2-Safe Client)',
        code: `import { parseShutterApiError, validateEventTrigger } from '@shutterpulse/shared';

const payload = ${snippetJson};

// 1. Catch README/type pitfalls locally before spending a round-trip
const preflight = validateEventTrigger(payload);
if (!preflight.valid) {
  throw new Error(preflight.issues.map((i) => \`\${i.code}: \${i.message}\`).join('; '));
}

// 2. Compile on Chiado Staging and safely handle B2 multi-JSON 400 errors
const resp = await fetch('${SHUTTER_NETWORKS.chiado.apiBase}/event/compile_trigger_definition', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(preflight.fixedPayload ?? payload),
});

const rawText = await resp.text();
if (!resp.ok) {
  const safeErr = parseShutterApiError(rawText, resp.status);
  throw new Error(safeErr.messages.join(' | '));
}
const { trigger_definition } = JSON.parse(rawText) as { trigger_definition: string };`,
      },
    ];
  }, [snippetJson]);

  const errorCount = validation ? validation.issues.filter((i) => i.severity === 'error').length : 0;
  const warningCount = validation ? validation.issues.filter((i) => i.severity === 'warning').length : 0;
  const canAutoFix = Boolean(validation && validation.autoFixed && validation.fixedPayload);

  // Measure native JSON.parse failure text when B2 multi-JSON triggers
  const nativeJsonParseError = useMemo(() => {
    if (!compileResult?.parsed_error?.is_malformed_multi_json) return null;
    try {
      JSON.parse(compileResult.parsed_error.raw_excerpt);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'SyntaxError: Unexpected trailing JSON token';
    }
  }, [compileResult]);

  return (
    <div className="view-stack">
      {/* Header */}
      <section className="panel" aria-labelledby="event-studio-heading">
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <div>
            <h1 id="event-studio-heading" className="section-heading">
              Event-Trigger Preflight Studio &amp; Live Chiado Compiler
            </h1>
            <p className="section-desc">
              Deterministic Solidity <code className="mono">eventSig</code> + predicate linter catching Shutter API README pitfalls (B3), unsupported keyper arrays/tuples, and safely isolating Shutter API&rsquo;s concatenated multi-JSON HTTP 400 bug (B2).
            </p>
          </div>
          <div className="btn-row">
            <StatusBadge tone="info" label="Chiado Staging Event API" />
            <StatusBadge tone="ok" label="B2 Multi-JSON Safe Parser" icon="shield" />
          </div>
        </div>
      </section>

      {/* 3 Instant Presets */}
      <section className="panel" aria-labelledby="presets-heading">
        <div className="panel-header" style={{ marginBottom: '12px' }}>
          <h2 id="presets-heading" className="panel-title">
            Instant Diagnostic Presets
          </h2>
        </div>

        <div className="preset-grid" role="group" aria-label="Event-trigger presets">
          {EVENT_STUDIO_PRESETS.map((preset) => {
            const active = selectedPresetId === preset.id;
            const isAutoFixedReady =
              active &&
              preset.badgeTone !== 'success' &&
              Boolean(validation?.valid) &&
              autoFixedPresetId === preset.id;
            const isManuallyFixedReady =
              active &&
              preset.badgeTone !== 'success' &&
              Boolean(validation?.valid) &&
              autoFixedPresetId !== preset.id &&
              rawJson !== preset.rawJson;
            const tone =
              isAutoFixedReady || isManuallyFixedReady
                ? 'ok'
                : preset.badgeTone === 'danger'
                  ? 'err'
                  : preset.badgeTone === 'success'
                    ? 'ok'
                    : 'warn';
            const badgeLabel = isAutoFixedReady
              ? 'Auto-Fixed · Ready'
              : isManuallyFixedReady
                ? 'Edited · Ready'
                : preset.badge;
            return (
              <button
                key={preset.id}
                type="button"
                className="preset-btn"
                aria-pressed={active}
                onClick={() => handleSelectPreset(preset)}
              >
                <div className="preset-head">
                  <span className="preset-title">{preset.label}</span>
                  <StatusBadge tone={tone} label={badgeLabel} />
                </div>
                <span className="preset-desc">{preset.description}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Split Editor + Live Preflight Diagnostics */}
      <section className="grid-split-wide" aria-label="Event-trigger JSON editor and preflight diagnostics">
        {/* Left: Editable JSON + Action Bar */}
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Trigger Compile Request Payload</h2>
              <p className="panel-subtitle">
                Edit raw JSON directly to test parameter order, <code className="mono">number</code> string typing, operators (<code className="mono">lt/lte/eq/gte/gt</code>), and <code className="mono">0x</code> hex topics.
              </p>
            </div>
          </div>

          <div className="view-stack" style={{ gap: '14px' }}>
            <div className="field">
              <label htmlFor="event-json-editor" className="field-label">
                <span>POST /api/event/compile_trigger_definition body</span>
                <span className="field-hint">Live deterministic lint on keystroke</span>
              </label>
              <textarea
                id="event-json-editor"
                className="textarea code-editor"
                value={rawJson}
                onChange={(e) => setRawJson(e.target.value)}
                spellCheck={false}
              />
            </div>

            {editorParsed.parseError && (
              <div className="callout callout-err" role="alert">
                <div className="callout-body mono">JSON Syntax Error: {editorParsed.parseError}</div>
              </div>
            )}

            <div className="btn-row">
              {canAutoFix && (
                <button type="button" className="btn btn-ok" onClick={handleAutoFixAll}>
                  <Wand2 size={15} aria-hidden="true" />
                  <span>Auto-Fix All Issues</span>
                </button>
              )}

              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleLiveCompile({ forceBrokenB2: false })}
                disabled={compiling || Boolean(editorParsed.parseError)}
              >
                <Play size={15} aria-hidden="true" />
                <span>{compiling && !b2DemoMode ? 'Compiling on Chiado…' : 'Compile on Live Chiado'}</span>
              </button>

              <button
                type="button"
                className="btn btn-danger-outline"
                onClick={() => void handleLiveCompile({ forceBrokenB2: true })}
                disabled={compiling}
              >
                <Bug size={15} aria-hidden="true" />
                <span>
                  {compiling && b2DemoMode
                    ? 'Probing Live B2 Bug…'
                    : 'Demonstrate Live B2 Triple-JSON Bug Safely'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Right: Deterministic Diagnostics & EVM Slot Breakdown */}
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Preflight Diagnostics</h2>
              <p className="panel-subtitle">
                Mirrors <code className="mono">shutter-api/internal/usecase/eventtrigger.go</code> validation rules locally.
              </p>
            </div>
            {validation && (
              <StatusBadge
                tone={validation.valid ? 'ok' : errorCount > 0 ? 'err' : 'warn'}
                label={
                  validation.valid
                    ? '0 Errors · Ready to Compile'
                    : `${errorCount} Error${errorCount === 1 ? '' : 's'}${warningCount > 0 ? ` · ${warningCount} Warn` : ''}`
                }
                icon={validation.valid ? 'check' : 'err'}
              />
            )}
          </div>

          <div className="view-stack" style={{ gap: '14px' }}>
            {validation && validation.issues.length === 0 ? (
              <div className="callout callout-ok" role="status">
                <div className="callout-title">
                  <CheckCircle2 size={16} aria-hidden="true" />
                  <span>All Solidity signature &amp; predicate checks passed.</span>
                </div>
                <div className="callout-body">
                  Safe to submit to <code className="mono">POST /api/event/compile_trigger_definition</code> for RLP trigger compilation.
                </div>
              </div>
            ) : validation ? (
              <div className="issue-list" role="list" aria-label="Validation diagnostics">
                {validation.issues.map((issue, i) => (
                  <div
                    key={`${issue.code}-${issue.field}-${i}`}
                    role="listitem"
                    className={`issue-item sev-${issue.severity}`}
                  >
                    <div className="issue-head">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <StatusBadge
                          tone={issue.severity === 'error' ? 'err' : issue.severity === 'warning' ? 'warn' : 'info'}
                          label={issue.severity.toUpperCase()}
                        />
                        <span className="issue-code">{issue.code}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span className="issue-field">{issue.field}</span>
                        {issue.autoFixed && <StatusBadge tone="ok" label="Auto-fixable" />}
                      </div>
                    </div>
                    <p className="issue-msg">{issue.message}</p>
                    {issue.suggestion && <div className="issue-fix">Fix: {issue.suggestion}</div>}
                  </div>
                ))}
              </div>
            ) : null}

            {/* Parsed Solidity Slot Map */}
            {validation?.parsedSignature && validation.parsedSignature.params.length > 0 && (
              <details className="disclosure" open>
                <summary>
                  <span>
                    Parsed EVM Topic &amp; Data Slot Map ({validation.parsedSignature.name})
                  </span>
                  <span className="mono" style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                    {validation.parsedSignature.params.length} params
                  </span>
                </summary>
                <div className="disclosure-body">
                  {validation.parsedSignature.canonicalTopic0Signature && (
                    <div style={{ marginBottom: '10px', fontSize: '12px', color: 'var(--ink-muted)' }}>
                      Canonical topic0:{' '}
                      <code className="hex-wrap" style={{ color: 'var(--ink-primary)' }}>
                        {validation.parsedSignature.canonicalTopic0Signature}
                      </code>
                    </div>
                  )}
                  <div className="table-region">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Param</th>
                          <th>Type</th>
                          <th>EVM Slot</th>
                          <th>Shutter Support</th>
                        </tr>
                      </thead>
                      <tbody>
                        {validation.parsedSignature.params.map((p, idx) => (
                          <tr key={`${p.name}-${idx}`}>
                            <td data-label="Param" className="mono" style={{ color: 'var(--ink-primary)' }}>
                              {p.name || `(unnamed #${idx})`}
                            </td>
                            <td data-label="Type" className="mono">
                              {p.canonicalType}
                            </td>
                            <td data-label="EVM Slot" className="mono">
                              {p.indexed ? `topic[${p.offset}]` : `data[${p.offset - 4}]`}
                            </td>
                            <td data-label="Shutter Support">
                              {p.isUnsupportedArray || p.isUnsupportedTupleOrStruct ? (
                                <StatusBadge tone="err" label="Unsupported by Keypers" />
                              ) : p.indexed ? (
                                <StatusBadge tone="info" label="eq · bytes" />
                              ) : p.canonicalType === 'uint256' ? (
                                <StatusBadge tone="ok" label="lt..gt · string number" />
                              ) : (
                                <StatusBadge tone="neutral" label="eq · bytes" />
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </details>
            )}
          </div>
        </div>
      </section>

      {/* Live Chiado Compile Result / B2 Multi-JSON Forensic Inspector */}
      {compileResult && (
        <section className="panel" aria-labelledby="compile-output-heading">
          <div className="panel-header">
            <div>
              <h2 id="compile-output-heading" className="panel-title">
                {compileResult.ok
                  ? 'Live Chiado Compiled Trigger Definition (RLP Hex)'
                  : compileResult.parsed_error?.is_malformed_multi_json
                    ? 'B2 Bug Caught Live: Concatenated Multi-JSON HTTP 400 Safely Isolated'
                    : 'Live Chiado Compiler Response'}
              </h2>
              <p className="panel-subtitle">
                Executed via{' '}
                <code className="mono">
                  {compileVia === 'worker'
                    ? 'POST /api/event/preflight (Worker proxy)'
                    : 'Direct Chiado Staging API'}
                </code>{' '}
                · HTTP {compileResult.status_code} · {formatMs(compileResult.latency_ms)}
              </p>
            </div>
            <StatusBadge
              tone={
                compileResult.ok
                  ? 'ok'
                  : compileResult.parsed_error?.is_malformed_multi_json
                    ? 'warn'
                    : 'err'
              }
              label={
                compileResult.ok
                  ? 'Compiled 200 OK'
                  : compileResult.parsed_error?.is_malformed_multi_json
                    ? `B2 Multi-JSON (${compileResult.parsed_error.chunk_count} Chunks Recovered)`
                    : `HTTP ${compileResult.status_code}`
              }
              withDot
            />
          </div>

          {compileResult.ok && compileResult.trigger_definition ? (
            <div className="view-stack" style={{ gap: '12px' }}>
              <div className="callout callout-ok">
                <div className="callout-head">
                  <span className="callout-title">
                    <CheckCircle2 size={16} aria-hidden="true" />
                    <span>
                      Valid RLP Trigger Definition ({(compileResult.trigger_definition.length - 2) / 2}{' '}
                      bytes)
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void handleCopyTriggerDef(compileResult.trigger_definition!)}
                  >
                    {copiedHex ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copiedHex ? 'Copied Hex' : 'Copy trigger_definition'}</span>
                  </button>
                </div>
                <div
                  className="hex-wrap"
                  style={{
                    padding: '10px 12px',
                    borderRadius: '6px',
                    backgroundColor: 'var(--bg-code)',
                    border: '1px solid var(--border-subtle)',
                    fontSize: '13px',
                    color: 'var(--ink-primary)',
                  }}
                >
                  {compileResult.trigger_definition}
                </div>
              </div>
            </div>
          ) : compileResult.parsed_error ? (
            <div className="grid-2">
              <div className="callout callout-err">
                <div className="callout-title">
                  <AlertTriangle size={16} aria-hidden="true" />
                  <span>
                    {compileResult.parsed_error.is_malformed_multi_json
                      ? `Raw Upstream Body (${compileResult.parsed_error.chunk_count} Concatenated JSON Payloads)`
                      : `Raw Upstream Error Response (HTTP ${compileResult.status_code || 'Network'})`}
                  </span>
                </div>
                {nativeJsonParseError && (
                  <p className="callout-body mono" style={{ color: 'var(--err-ink)' }}>
                    Standard JSON.parse() crashes: {nativeJsonParseError}
                  </p>
                )}
                <pre
                  className="code-pre"
                  style={{
                    backgroundColor: 'var(--bg-code)',
                    borderRadius: '6px',
                    border: '1px solid var(--err-border)',
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                  }}
                >
                  <code>
                    {compileResult.parsed_error.raw_excerpt ||
                      `(Empty HTTP ${compileResult.status_code} response body from upstream gateway)`}
                  </code>
                </pre>
              </div>

              <div
                className={`callout ${
                  compileResult.parsed_error.chunk_count > 0 ? 'callout-ok' : 'callout-warn'
                }`}
              >
                <div className="callout-title">
                  {compileResult.parsed_error.chunk_count > 0 ? (
                    <CheckCircle2 size={16} aria-hidden="true" />
                  ) : (
                    <AlertTriangle size={16} aria-hidden="true" />
                  )}
                  <span>
                    {compileResult.parsed_error.chunk_count > 0
                      ? 'ShutterPulse Safe Recovery (parseShutterApiError)'
                      : 'Upstream Gateway Transient Error (Handled Safely)'}
                  </span>
                </div>
                {compileResult.parsed_error.chunk_count > 0 ? (
                  <>
                    <p className="callout-body">
                      Recovered <strong>{compileResult.parsed_error.chunk_count}</strong> distinct JSON chunk
                      {compileResult.parsed_error.chunk_count === 1 ? '' : 's'} without throwing or crashing client JSON decoding:
                    </p>
                    <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '13px', color: 'var(--ink-primary)' }}>
                      {compileResult.parsed_error.messages.map((m, idx) => (
                        <li key={idx} className="hex-wrap" style={{ marginBottom: '6px' }}>
                          {m}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="callout-body">
                    Chiado Staging returned HTTP <strong>{compileResult.status_code || 0}</strong> with no JSON payload (a known transient gateway condition on Chiado Staging). ShutterPulse caught the non-JSON response without throwing; retry in a moment.
                  </p>
                )}
              </div>
            </div>
          ) : null}
        </section>
      )}

      {/* Copyable Generated Snippets */}
      <section className="panel" aria-labelledby="event-snippets-heading">
        <div className="panel-header">
          <div>
            <h2 id="event-snippets-heading" className="panel-title">
              Generated Event-Trigger Integration Snippets
            </h2>
            <p className="panel-subtitle">
              Automatically uses your validated (or auto-fixed) trigger payload.
            </p>
          </div>
        </div>
        <CodeBlock tabs={codeTabs} ariaLabel="Event-Trigger generated code snippets" />
      </section>
    </div>
  );
}
