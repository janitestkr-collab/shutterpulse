import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  KeyRound,
  Lock,
  Unlock,
} from 'lucide-react';
import {
  decryptData,
  encryptData,
  generateRandomHex32,
  hexToUtf8,
  utf8ToHex,
  type VectorVerificationResult,
} from '@shutterpulse/crypto';
import { SHUTTER_NETWORKS, sanitizeErrorText } from '@shutterpulse/shared';
import {
  fetchChiadoDecryptionKey,
  fetchChiadoEncryptionData,
  registerChiadoIdentity,
} from '../lib/api';
import { HISTORICAL_CHIADO_EON16_PROOF } from '../lib/fixtures';
import { copyToClipboard, formatExactMs, shortHash } from '../lib/format';
import { CodeBlock, type CodeSnippetTab } from './CodeBlock';
import { StatusBadge } from './StatusBadge';

interface BlsWorkbenchTabProps {
  vectorsRunning: boolean;
  vectorResults: VectorVerificationResult[] | null;
  vectorTotalMs: number | null;
  onRunOfficialVectors: () => void;
}

interface LabRunState {
  mode: 'live-chiado' | 'historical-eon16';
  plaintext: string;
  eon: number;
  identity: string;
  identityPrefix?: string;
  txHash: string;
  decryptionTimestamp: number | null;
  ciphertextHex: string;
  ciphertextBytes: number;
  localEncryptMs: number;
  decryptionKey: string | null;
  decryptedText: string | null;
  localDecryptMs: number | null;
  plaintextMatch: boolean | null;
  keyPollStatus: string | null;
}

const DEFAULT_MESSAGE = JSON.stringify(
  {
    type: 'sealed_bid',
    auction_id: 'gnosis-dao-0x36-r2',
    amount_xdai: '42.50',
  },
  null,
  2,
);

function executeHistoricalProof(message: string): LabRunState {
  const msg = message.trim() ? message : 'ShutterPulse Chiado Eon-16 Verification';
  const msgHex = utf8ToHex(msg);
  const sigma = generateRandomHex32();

  const tEnc0 = performance.now();
  const cipherHex = encryptData(
    msgHex,
    HISTORICAL_CHIADO_EON16_PROOF.identity,
    HISTORICAL_CHIADO_EON16_PROOF.eon_key,
    sigma,
  );
  const encMs = performance.now() - tEnc0;

  const tDec0 = performance.now();
  const decryptedHex = decryptData(cipherHex, HISTORICAL_CHIADO_EON16_PROOF.decryption_key);
  const decMs = performance.now() - tDec0;
  const decryptedStr = hexToUtf8(decryptedHex);

  return {
    mode: 'historical-eon16',
    plaintext: msg,
    eon: HISTORICAL_CHIADO_EON16_PROOF.eon,
    identity: HISTORICAL_CHIADO_EON16_PROOF.identity,
    txHash: HISTORICAL_CHIADO_EON16_PROOF.tx_hash,
    decryptionTimestamp: null,
    ciphertextHex: cipherHex,
    ciphertextBytes: (cipherHex.length - 2) / 2,
    localEncryptMs: encMs,
    decryptionKey: HISTORICAL_CHIADO_EON16_PROOF.decryption_key,
    decryptedText: decryptedStr,
    localDecryptMs: decMs,
    plaintextMatch: decryptedStr === msg,
    keyPollStatus:
      'Verified locally against real Chiado Eon-16 eon_key and keyper-released decryption_key (Block #24,325,416).',
  };
}

function ShutterAperture({ state }: { state: 'idle' | 'sealed' | 'unlocked' }) {
  return (
    <div className="aperture-stage" data-state={state}>
      <svg
        className="aperture-svg"
        viewBox="0 0 100 100"
        role="img"
        aria-label={
          state === 'unlocked'
            ? 'Shutter aperture open, ciphertext unlocked'
            : state === 'sealed'
              ? 'Shutter aperture closed, ciphertext threshold sealed'
              : 'Shutter aperture ready'
        }
      >
        <defs>
          <clipPath id="shutter-aperture-clip">
            <circle cx="50" cy="50" r="41.5" />
          </clipPath>
        </defs>
        <circle cx="50" cy="50" r="42" className="aperture-ring" strokeWidth="1.6" />
        <g clipPath="url(#shutter-aperture-clip)">
          <g className="aperture-blades" strokeWidth="1.45" strokeLinecap="round">
            <line x1="50" y1="4" x2="67" y2="39" className="aperture-blade" />
            <line x1="90" y1="27" x2="59" y2="49" className="aperture-blade" />
            <line x1="90" y1="73" x2="50" y2="62" className="aperture-blade" />
            <line x1="50" y1="96" x2="33" y2="61" className="aperture-blade" />
            <line x1="10" y1="73" x2="41" y2="51" className="aperture-blade" />
            <line x1="10" y1="27" x2="50" y2="38" className="aperture-blade" />
          </g>
        </g>
        <g className="aperture-core">
          <circle
            cx="50"
            cy="50"
            r="14"
            fill="none"
            stroke={state === 'unlocked' ? 'var(--ok-solid)' : 'var(--border-strong)'}
            strokeWidth="1.4"
          />
          {state === 'unlocked' && (
            <path
              d="M44.5 50.5L48.5 54.2L56 46.2"
              fill="none"
              stroke="var(--ok-solid)"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </g>
      </svg>

      <span className={`aperture-status state-${state}`}>
        {state === 'unlocked' ? (
          <>
            <Unlock size={12} aria-hidden="true" />
            <span>UNLOCKED</span>
          </>
        ) : state === 'sealed' ? (
          <>
            <Lock size={12} aria-hidden="true" />
            <span>SEALED</span>
          </>
        ) : (
          <span>READY</span>
        )}
      </span>
    </div>
  );
}

export function BlsWorkbenchTab({
  vectorResults,
  vectorTotalMs,
}: BlsWorkbenchTabProps) {
  const [plaintext, setPlaintext] = useState(DEFAULT_MESSAGE);
  const [leadSec, setLeadSec] = useState<number>(65);
  const [labBusy, setLabBusy] = useState(false);
  const [pollBusy, setPollBusy] = useState(false);
  const [labError, setLabError] = useState<string | null>(null);
  const [labState, setLabState] = useState<LabRunState | null>(null);
  const [aperturePulse, setAperturePulse] = useState<'sealed' | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Run genuine pure-JS BLS12-381 proof against the committed Chiado Eon-16 fixture on first open
  useEffect(() => {
    try {
      setLabState(executeHistoricalProof(DEFAULT_MESSAGE));
    } catch {
      // Remain idle if environment blocks crypto
    }
  }, []);

  useEffect(() => {
    if (!labState?.decryptionTimestamp || labState.decryptedText != null) return;
    const id = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [labState?.decryptionTimestamp, labState?.decryptedText]);

  function handleRunHistoricalProof() {
    setLabError(null);
    setAperturePulse('sealed');
    try {
      const next = executeHistoricalProof(plaintext);
      setLabState(next);
      window.setTimeout(() => setAperturePulse(null), 160);
    } catch (err) {
      setAperturePulse(null);
      setLabError(
        sanitizeErrorText(err instanceof Error ? err.message : String(err)) ??
          'Local cryptographic proof failed.',
      );
    }
  }

  async function handleLiveChiadoEncrypt() {
    if (labBusy) return;
    setLabBusy(true);
    setLabError(null);
    const msg = plaintext.trim() ? plaintext : 'ShutterPulse Live Chiado Time-Lock Test';
    try {
      const identityPrefix = generateRandomHex32();
      const sigma = generateRandomHex32();
      const msgHex = utf8ToHex(msg);
      const unlockTs = Math.floor(Date.now() / 1000) + leadSec;

      const encData = await fetchChiadoEncryptionData(identityPrefix);

      const tEnc0 = performance.now();
      const cipherHex = encryptData(msgHex, encData.identity, encData.eon_key, sigma);
      const encMs = performance.now() - tEnc0;

      const reg = await registerChiadoIdentity(unlockTs, identityPrefix);

      setNowSec(Math.floor(Date.now() / 1000));
      setLabState({
        mode: 'live-chiado',
        plaintext: msg,
        eon: reg.eon,
        identity: reg.identity,
        identityPrefix,
        txHash: reg.tx_hash,
        decryptionTimestamp: unlockTs,
        ciphertextHex: cipherHex,
        ciphertextBytes: (cipherHex.length - 2) / 2,
        localEncryptMs: encMs,
        decryptionKey: null,
        decryptedText: null,
        localDecryptMs: null,
        plaintextMatch: null,
        keyPollStatus:
          'Encrypted locally before registration. Wait for countdown to reach 0s, then click Fetch Key & Decrypt Locally.',
      });
    } catch (err) {
      const msgErr = sanitizeErrorText(err instanceof Error ? err.message : String(err)) ?? 'Request failed';
      setLabError(
        `Chiado Staging request failed (${msgErr}). Use Verify Historical Eon-16 Proof to test real BLS12-381 locally anytime.`,
      );
    } finally {
      setLabBusy(false);
    }
  }

  async function handleFetchKeyAndDecrypt() {
    if (!labState || pollBusy) return;
    setPollBusy(true);
    setLabError(null);
    try {
      const res = await fetchChiadoDecryptionKey(labState.identity);
      if (!res.found || !res.decryption_key) {
        setLabState((prev) =>
          prev
            ? {
                ...prev,
                keyPollStatus: `HTTP ${res.status_code}: ${res.message}`,
              }
            : prev,
        );
        return;
      }

      const tDec0 = performance.now();
      const decryptedHex = decryptData(labState.ciphertextHex, res.decryption_key);
      const decMs = performance.now() - tDec0;
      const decryptedStr = hexToUtf8(decryptedHex);

      setLabState((prev) =>
        prev
          ? {
              ...prev,
              decryptionKey: res.decryption_key,
              decryptedText: decryptedStr,
              localDecryptMs: decMs,
              plaintextMatch: decryptedStr === prev.plaintext,
              keyPollStatus: 'Key released by Chiado keypers and decrypted locally in browser.',
            }
          : prev,
      );
    } catch (err) {
      setLabError(
        sanitizeErrorText(err instanceof Error ? err.message : String(err)) ??
          'Failed fetching key or decrypting.',
      );
    } finally {
      setPollBusy(false);
    }
  }

  async function handleCopy(key: string, val: string) {
    const ok = await copyToClipboard(val);
    if (ok) {
      setCopiedField(key);
      window.setTimeout(() => setCopiedField(null), 1500);
    }
  }

  const vectorPassCount = vectorResults ? vectorResults.filter((r) => r.pass).length : 0;
  const remainingSec =
    labState?.decryptionTimestamp != null ? Math.max(0, labState.decryptionTimestamp - nowSec) : 0;

  const effectiveInput = plaintext.trim() ? plaintext : 'ShutterPulse Chiado Eon-16 Verification';
  const isInputModified = Boolean(labState && labState.plaintext !== effectiveInput);

  const apertureState: 'idle' | 'sealed' | 'unlocked' = aperturePulse
    ? aperturePulse
    : !labState || isInputModified
      ? 'idle'
      : labState.plaintextMatch === true
        ? 'unlocked'
        : 'sealed';

  const payloadBytes = useMemo(() => new TextEncoder().encode(plaintext).length, [plaintext]);

  const snippetTabs = useMemo<CodeSnippetTab[]>(() => {
    const safeMsg = (plaintext || 'Hello Shutter').replace(/`/g, '\\`');
    return [
      {
        id: 'ts-universal',
        label: 'TypeScript',
        code: `import { encryptData, decryptData, generateRandomHex32, utf8ToHex, hexToUtf8 } from '@shutterpulse/crypto';

const API = 'https://shutter-api.chiado.staging.shutter.network/api';
const SIGNER = '0xd150bbf86C686de1a25820A94c2C2397e0bC54ab';
const identityPrefix = generateRandomHex32();
const sigma = generateRandomHex32();
const decryptionTimestamp = Math.floor(Date.now() / 1000) + ${leadSec};

const { message: enc } = await fetch(
  \`\${API}/time/get_data_for_encryption?address=\${SIGNER}&identityPrefix=\${identityPrefix}\`
).then((r) => r.json());
const ciphertext = encryptData(utf8ToHex(\`${safeMsg}\`), enc.identity, enc.eon_key, sigma);

const { message: reg } = await fetch(\`\${API}/time/register_identity\`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ decryptionTimestamp, identityPrefix }),
}).then((r) => r.json());

const { message: keyRes } = await fetch(\`\${API}/time/get_decryption_key?identity=\${reg.identity}\`).then((r) => r.json());
const plaintext = hexToUtf8(decryptData(ciphertext, keyRes.decryption_key));`,
      },
      {
        id: 'curl',
        label: 'cURL',
        code: `# 1. Get active Eon public key and deterministic identity
curl -sS "https://shutter-api.chiado.staging.shutter.network/api/time/get_data_for_encryption?address=0xd150bbf86C686de1a25820A94c2C2397e0bC54ab&identityPrefix=0x0000000000000000000000000000000000000000000000000000000000000001" | jq .

# 2. Register identity for future Unix timestamp (+${leadSec}s)
UNLOCK_TS=$(( $(date +%s) + ${leadSec} ))
curl -sS -X POST "https://shutter-api.chiado.staging.shutter.network/api/time/register_identity" \\
  -H "Content-Type: application/json" \\
  -d "{\\"decryptionTimestamp\\": \${UNLOCK_TS}, \\"identityPrefix\\": \\"0x0000000000000000000000000000000000000000000000000000000000000001\\"}" | jq .

# 3. Poll released decryption key after UNLOCK_TS
curl -sS "https://shutter-api.chiado.staging.shutter.network/api/time/get_decryption_key?identity=${labState?.identity ?? HISTORICAL_CHIADO_EON16_PROOF.identity}" | jq .`,
      },
      {
        id: 'cf-worker',
        label: 'Cloudflare Worker',
        code: `// Cloudflare Workers Free Plan caps CPU at 10ms per request,
// while BLS12-381 pairings take ~34 to 52ms. Keep Workers < 2ms CPU
// by proxying registration/key lookup on-Worker and running
// @shutterpulse/crypto in the browser or an async canary runner.
export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/shutter/key') {
      const identity = url.searchParams.get('identity') ?? '';
      const upstream = await fetch(
        \`https://shutter-api.chiado.staging.shutter.network/api/time/get_decryption_key?identity=\${encodeURIComponent(identity)}\`
      );
      return new Response(upstream.body, {
        status: upstream.status,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
    return new Response('OK');
  },
};`,
      },
    ];
  }, [plaintext, leadSec, labState?.identity]);

  return (
    <div>
      {/* 1. Title Band */}
      <section className="band-compact band-tinted" aria-labelledby="workbench-heading">
        <div className="container">
          <div className="page-title-row">
            <div>
              <h1 id="workbench-heading" className="section-heading">
                BLS12-381 Threshold Cryptography Workbench
              </h1>
              <p className="section-desc">
                Zero-WASM browser and Cloudflare Worker execution for Shutter v0x03
              </p>
            </div>
          </div>

          {vectorResults && (
            <details className="swiss-disclosure" open style={{ marginTop: '14px' }}>
              <summary>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <CheckCircle2 size={15} style={{ color: 'var(--ok-ink)' }} aria-hidden="true" />
                  <span>
                    {vectorPassCount} / {vectorResults.length} Official Shutter SDK Vectors Matched Byte-for-Byte
                  </span>
                </span>
                <span
                  className="swiss-disclosure-meta mono tabular"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                >
                  <span>
                    Total {formatExactMs(vectorTotalMs)} (avg {formatExactMs((vectorTotalMs ?? 0) / vectorResults.length)} / op)
                  </span>
                  <ChevronDown size={14} aria-hidden="true" />
                </span>
              </summary>
              <div className="swiss-disclosure-body">
                <div className="table-region" tabIndex={0} role="region" aria-label="Official 18-vector verification table">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Vector</th>
                        <th>Operation</th>
                        <th>Payload Spec</th>
                        <th>Client CPU</th>
                        <th>Output Prefix</th>
                        <th>Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {vectorResults.map((row) => (
                        <tr key={row.id}>
                          <td data-label="Vector" className="mono" style={{ color: 'var(--ink-primary)' }}>
                            #{row.id} {row.name}
                          </td>
                          <td data-label="Operation">
                            <StatusBadge
                              tone={row.type === 'encryption' ? 'info' : 'neutral'}
                              label={row.type === 'encryption' ? 'encryptData' : 'decryptData'}
                            />
                          </td>
                          <td data-label="Payload Spec">{row.description}</td>
                          <td data-label="Client CPU" className="mono tabular">
                            {formatExactMs(row.durationMs)}
                          </td>
                          <td data-label="Output Prefix" className="hex-wrap" style={{ fontSize: 'var(--text-xs)' }}>
                            {shortHash(row.actual ?? row.error ?? '-', 16, 8)}
                          </td>
                          <td data-label="Result">
                            <StatusBadge
                              tone={row.pass ? 'ok' : 'err'}
                              label={row.pass ? 'PASS' : 'MISMATCH'}
                              icon={row.pass ? 'check' : 'err'}
                            />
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
      </section>

      {/* 2. Signature 3-Column Optical Chamber */}
      <section className="band-flush" aria-label="BLS12-381 threshold cryptography optical chamber">
        <div className="container">
          <div className="chamber-grid">
            {/* Column 1: Plaintext Input */}
            <div className="chamber-col">
              <h2 className="col-title">Plaintext Input</h2>

              <div className="field">
                <label htmlFor="wb-plaintext" className="field-label">
                  <span>Editable Payload</span>
                  <span className="mono tabular">{payloadBytes} bytes</span>
                </label>
                <textarea
                  id="wb-plaintext"
                  className="textarea code-editor"
                  value={plaintext}
                  onChange={(e) => setPlaintext(e.target.value)}
                  spellCheck={false}
                />
              </div>

              <div className="field">
                <label htmlFor="wb-lead-sec" className="field-label">
                  <span>Unlock Lead</span>
                  <span>Chiado time-lock window</span>
                </label>
                <select
                  id="wb-lead-sec"
                  className="select"
                  value={leadSec}
                  onChange={(e) => setLeadSec(Number(e.target.value))}
                >
                  <option value={30}>30s fast test</option>
                  <option value={65}>65s Chiado lead</option>
                  <option value={120}>120s (2 minutes)</option>
                  <option value={300}>300s (5 minutes)</option>
                </select>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: 'auto' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-full"
                  onClick={() => void handleLiveChiadoEncrypt()}
                  disabled={labBusy}
                >
                  <span>
                    {labBusy ? 'Encrypting & Registering...' : 'Encrypt & Register Live on Chiado'}
                  </span>
                </button>

                <button
                  type="button"
                  className="btn btn-full"
                  onClick={handleRunHistoricalProof}
                  disabled={labBusy}
                >
                  <span>Verify Historical Eon-16 Proof</span>
                </button>
              </div>

              {labError && (
                <div className="callout callout-err" role="alert">
                  <div className="callout-body">{labError}</div>
                </div>
              )}
            </div>

            {/* Column 2: Shutter v0x03 Threshold Seal */}
            <div className="chamber-col">
              <h2 className="col-title">Shutter v0x03 Threshold Seal</h2>

              <ShutterAperture state={apertureState} />

              <div className="well">
                <div className="well-header">
                  <span className="tabular">
                    Sealed Ciphertext ({labState ? `${labState.ciphertextBytes} bytes` : 'pending'})
                  </span>
                  {labState && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void handleCopy('cipher', labState.ciphertextHex)}
                    >
                      {copiedField === 'cipher' ? (
                        <Check size={12} aria-hidden="true" />
                      ) : (
                        <Copy size={12} aria-hidden="true" />
                      )}
                      <span>{copiedField === 'cipher' ? 'Copied' : 'Copy'}</span>
                    </button>
                  )}
                </div>
                <div className="cipher-preview" title={labState?.ciphertextHex}>
                  {labState ? shortHash(labState.ciphertextHex, 28, 12) : 'Run a local proof or live Chiado registration to generate a v0x03 ciphertext.'}
                </div>
              </div>

              <div className="telemetry-rows">
                <div className="telemetry-row">
                  <span className="telemetry-key">Network</span>
                  <span className="telemetry-val">
                    Chiado Eon {labState?.eon ?? HISTORICAL_CHIADO_EON16_PROOF.eon}
                  </span>
                </div>
                <div className="telemetry-row">
                  <span className="telemetry-key">Tx</span>
                  <span className="telemetry-val">
                    {labState ? (
                      <a
                        href={`${SHUTTER_NETWORKS.chiado.explorerTxBase}${labState.txHash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="evidence-link"
                      >
                        <span>{shortHash(labState.txHash, 10, 8)}</span>
                        <ExternalLink size={11} aria-hidden="true" />
                      </a>
                    ) : (
                      '-'
                    )}
                  </span>
                </div>
                <div className="telemetry-row">
                  <span className="telemetry-key">Local Encrypt</span>
                  <span className="telemetry-val">
                    {labState ? formatExactMs(labState.localEncryptMs) : '-'}
                  </span>
                </div>
                <div className="telemetry-row">
                  <span className="telemetry-key">Key Release</span>
                  <span className="telemetry-val">
                    {labState?.mode === 'historical-eon16'
                      ? 'Verified Eon-16 Key'
                      : labState?.decryptedText != null
                        ? 'Released on Chiado'
                        : labState?.decryptionTimestamp != null
                          ? remainingSec > 0
                            ? `${remainingSec}s remaining`
                            : 'Unlock reached'
                          : '-'}
                  </span>
                </div>
              </div>
            </div>

            {/* Column 3: Verified Decrypted Proof */}
            <div className="chamber-col">
              <h2 className="col-title">Verified Decrypted Proof</h2>

              {isInputModified ? (
                <div className="verified-banner pending" role="status">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <Clock size={14} aria-hidden="true" />
                    <span>Input Modified, Re-run Proof</span>
                  </span>
                  <span className="mono">stale</span>
                </div>
              ) : labState?.plaintextMatch === true ? (
                <div className="verified-banner" role="status">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <Check size={14} strokeWidth={2.5} aria-hidden="true" />
                    <span>Plaintext Match Verified</span>
                  </span>
                  <span className="mono">v0x03</span>
                </div>
              ) : labState?.mode === 'live-chiado' ? (
                <div className="verified-banner pending" role="status">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <Clock size={14} aria-hidden="true" />
                    <span>
                      {remainingSec > 0
                        ? `Sealed for ${remainingSec}s`
                        : 'Unlock time reached, poll keyper'}
                    </span>
                  </span>
                </div>
              ) : (
                <div className="verified-banner idle">
                  <span>Awaiting cryptographic proof</span>
                </div>
              )}

              {labState?.decryptedText != null ? (
                <pre className="decrypted-well">
                  <code>{labState.decryptedText}</code>
                </pre>
              ) : labState?.mode === 'live-chiado' ? (
                <div className="well" style={{ gap: '10px' }}>
                  <p className="callout-body" style={{ fontSize: 'var(--text-xs)' }}>
                    {labState.keyPollStatus}
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary btn-full"
                    onClick={() => void handleFetchKeyAndDecrypt()}
                    disabled={pollBusy}
                  >
                    <KeyRound size={14} aria-hidden="true" />
                    <span>{pollBusy ? 'Polling Keyper...' : 'Fetch Key & Decrypt Locally'}</span>
                  </button>
                </div>
              ) : (
                <div className="well">
                  <p className="callout-body" style={{ fontSize: 'var(--text-xs)' }}>
                    Click Verify Historical Eon-16 Proof or Encrypt &amp; Register Live on Chiado.
                  </p>
                </div>
              )}

              <div className="telemetry-rows">
                <div className="telemetry-row">
                  <span className="telemetry-key">Local Decrypt</span>
                  <span className="telemetry-val">
                    {labState?.localDecryptMs != null ? formatExactMs(labState.localDecryptMs) : '-'}
                  </span>
                </div>
                <div className="telemetry-row">
                  <span className="telemetry-key">Integrity</span>
                  <span
                    className={`telemetry-val ${
                      isInputModified
                        ? 'tone-warn'
                        : labState?.plaintextMatch === true
                          ? 'tone-ok'
                          : labState?.plaintextMatch === false
                            ? 'tone-err'
                            : ''
                    }`}
                  >
                    {isInputModified
                      ? 'Input Modified (Stale)'
                      : labState?.plaintextMatch === true
                        ? 'Exact Match'
                        : labState?.plaintextMatch === false
                          ? 'Mismatch'
                          : 'Awaiting Key'}
                  </span>
                </div>
                <div className="telemetry-row">
                  <span className="telemetry-key">Bundle</span>
                  <span className="telemetry-val">31.88 KB / 0 WASM</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Compact Bottom Integration Snippet Dock */}
      <section className="band-last" aria-label="Integration code snippets">
        <div className="container">
          <CodeBlock
            tabs={snippetTabs}
            ariaLabel="BLS12-381 integration code snippets"
            compact
          />
        </div>
      </section>
    </div>
  );
}
