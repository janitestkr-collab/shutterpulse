import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  AlertTriangle,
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
import {
  SHUTTER_MAINNET_REVEAL_BENCHMARK,
  SHUTTER_NETWORKS,
  SHUTTER_REVEAL_DELAY_THRESHOLD_MS,
  classifyRevealDelay,
  sanitizeErrorText,
} from '@shutterpulse/shared';
import {
  fetchChiadoDecryptionKey,
  fetchChiadoEncryptionData,
  registerChiadoIdentity,
} from '../lib/api';
import { HISTORICAL_CHIADO_EON16_PROOF } from '../lib/fixtures';
import { copyToClipboard, formatExactMs, formatMs, shortHash } from '../lib/format';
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
  liveKeyReleaseDelayMs: number | null;
  plaintextMatch: boolean | null;
  localDecryptError: string | null;
  keyPollStatus: string | null;
}

const DELAY_SIM_PRESETS = [
  { id: 'median', label: '6.4s Normal', ms: SHUTTER_MAINNET_REVEAL_BENCHMARK.medianMs },
  { id: 'max', label: '14.8s Max', ms: SHUTTER_MAINNET_REVEAL_BENCHMARK.maxMs },
  { id: 'delayed', label: '35s (30s+)', ms: 35_000 },
] as const;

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
    liveKeyReleaseDelayMs: null,
    plaintextMatch: decryptedStr === msg,
    localDecryptError: null,
    keyPollStatus:
      'Verified locally against real Chiado Eon-16 eon_key and keyper-released decryption_key (Block #24,325,416).',
  };
}

const IRIS_ANGLES = [0, 60, 120, 180, 240, 300] as const;
const BEZEL_TICKS = Array.from({ length: 36 }, (_, i) => i * 10);

function ShutterAperture({ state }: { state: 'idle' | 'sealed' | 'unlocked' }) {
  const statusDetail =
    state === 'unlocked'
      ? 'KEYPER THRESHOLD MET'
      : state === 'sealed'
        ? 'TIME-LOCKED · BLS12-381'
        : 'AWAITING PAYLOAD';

  return (
    <div className="aperture-stage" data-state={state}>
      <svg
        className="aperture-svg"
        viewBox="0 0 180 180"
        role="img"
        aria-label={
          state === 'unlocked'
            ? 'Shutter optical iris open, ciphertext unlocked'
            : state === 'sealed'
              ? 'Shutter optical iris closed, ciphertext threshold sealed'
              : 'Shutter optical iris ready'
        }
      >
        <defs>
          <clipPath id="shutter-iris-clip">
            <circle cx="90" cy="90" r="62" />
          </clipPath>

          {/* Milled brushed-aluminum lens housing */}
          <linearGradient id="shutter-bezel-grad" x1="18%" y1="10%" x2="84%" y2="92%">
            <stop offset="0%" stopColor="#f8f9fb" />
            <stop offset="38%" stopColor="#e5e7ec" />
            <stop offset="68%" stopColor="#cfd4dd" />
            <stop offset="100%" stopColor="#eef0f4" />
          </linearGradient>

          <linearGradient id="shutter-recess-grad" x1="20%" y1="15%" x2="80%" y2="85%">
            <stop offset="0%" stopColor="#14161a" />
            <stop offset="100%" stopColor="#262a33" />
          </linearGradient>

          {/* Machined anodized titanium iris blade */}
          <linearGradient id="shutter-blade-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#2b303a" />
            <stop offset="48%" stopColor="#1c1f26" />
            <stop offset="100%" stopColor="#121419" />
          </linearGradient>

          {/* Sapphire optical core cavity */}
          <radialGradient id="shutter-cavity-unlocked" cx="44%" cy="38%" r="62%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="52%" stopColor="#ecfdf5" />
            <stop offset="100%" stopColor="#d1fae5" />
          </radialGradient>

          <radialGradient id="shutter-cavity-sealed" cx="48%" cy="42%" r="60%">
            <stop offset="0%" stopColor="#2d261c" />
            <stop offset="100%" stopColor="#141210" />
          </radialGradient>

          <radialGradient id="shutter-cavity-idle" cx="44%" cy="38%" r="62%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#e5e7eb" />
          </radialGradient>

          <filter id="shutter-blade-shadow" x="-15%" y="-15%" width="130%" height="130%">
            <feDropShadow dx="0" dy="1.4" stdDeviation="1.6" floodColor="#000000" floodOpacity="0.48" />
          </filter>

          <filter id="shutter-housing-shadow" x="-15%" y="-15%" width="130%" height="135%">
            <feDropShadow dx="0" dy="4" stdDeviation="5" floodColor="#0f172a" floodOpacity="0.12" />
          </filter>
        </defs>

        {/* Grounded machined aluminum outer housing */}
        <g filter="url(#shutter-housing-shadow)">
          <circle cx="90" cy="90" r="82" fill="url(#shutter-bezel-grad)" stroke="#d1d5db" strokeWidth="1" />
          <circle cx="90" cy="90" r="80.5" fill="none" stroke="rgba(255,255,255,0.85)" strokeWidth="1" />
        </g>

        {/* 36 Precision Leica-style barrel calibration ticks */}
        <g aria-hidden="true">
          {BEZEL_TICKS.map((deg) => {
            const major = deg % 90 === 0;
            const med = deg % 30 === 0;
            const y1 = major ? 12.5 : med ? 13.5 : 14.5;
            const y2 = 18.5;
            return (
              <line
                key={deg}
                x1="90"
                y1={y1}
                x2="90"
                y2={y2}
                transform={`rotate(${deg} 90 90)`}
                stroke={major ? '#111827' : med ? '#6b7280' : '#9ca3af'}
                strokeWidth={major ? 1.5 : med ? 1.1 : 0.75}
                strokeLinecap="round"
              />
            );
          })}
        </g>

        {/* Recessed optical barrel well */}
        <circle cx="90" cy="90" r="68" fill="url(#shutter-recess-grad)" stroke="#9ca3af" strokeWidth="0.9" />
        <circle cx="90" cy="90" r="63.5" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="0.8" />

        {/* Sapphire optical cavity visible through the iris opening */}
        <circle
          cx="90"
          cy="90"
          r="62"
          fill={
            state === 'unlocked'
              ? 'url(#shutter-cavity-unlocked)'
              : state === 'sealed'
                ? 'url(#shutter-cavity-sealed)'
                : 'url(#shutter-cavity-idle)'
          }
        />

        {/* Delicate optical calibration reticle inside core */}
        <g className="aperture-core">
          <circle
            cx="90"
            cy="90"
            r="28"
            fill="none"
            stroke={state === 'unlocked' ? 'rgba(5,150,105,0.28)' : 'rgba(107,114,128,0.22)'}
            strokeWidth="1"
            strokeDasharray="2 3"
          />
          <circle
            cx="90"
            cy="90"
            r="20"
            fill={state === 'unlocked' ? 'rgba(16,185,129,0.10)' : 'rgba(17,24,39,0.04)'}
            stroke={state === 'unlocked' ? '#059669' : '#9ca3af'}
            strokeWidth="1.25"
          />
          {state === 'unlocked' ? (
            <path
              d="M81.5 90.4 L87.4 96.0 L99.0 83.8"
              fill="none"
              stroke="#059669"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : state === 'sealed' ? (
            <circle cx="90" cy="90" r="3.5" fill="#d97706" />
          ) : (
            <circle cx="90" cy="90" r="3.5" fill="#6b7280" />
          )}
          {/* Specular optical glass reflection arc */}
          <path
            d="M 73 77 A 23 23 0 0 1 104 71"
            fill="none"
            stroke="rgba(255,255,255,0.75)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </g>

        {/* 6 Mathematically Identical Pivoting Anodized Mechanical Iris Blades */}
        <g clipPath="url(#shutter-iris-clip)">
          {IRIS_ANGLES.map((deg) => (
            <g key={deg} transform={`rotate(${deg} 90 90)`}>
              <g className="aperture-blade-pivot">
                <path
                  d="M 90 26 L 109 156 L 184 156 L 184 24 L 130 -8 Z"
                  fill="url(#shutter-blade-grad)"
                  stroke="rgba(255,255,255,0.18)"
                  strokeWidth="0.85"
                  strokeLinejoin="round"
                  filter="url(#shutter-blade-shadow)"
                />
                {/* Machined chamfer highlight along the leading iris edge */}
                <line
                  x1="90"
                  y1="26"
                  x2="109"
                  y2="156"
                  className="aperture-blade-edge"
                  strokeWidth="1.15"
                />
              </g>
            </g>
          ))}
        </g>

        {/* Inner machined chamfer lip framing the iris */}
        <circle
          cx="90"
          cy="90"
          r="62"
          fill="none"
          stroke={state === 'unlocked' ? 'rgba(5,150,105,0.45)' : state === 'sealed' ? 'rgba(217,119,6,0.45)' : 'rgba(255,255,255,0.22)'}
          strokeWidth="1.4"
        />
      </svg>

      <div className="aperture-caption">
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
        <span className="aperture-sub">{statusDetail}</span>
      </div>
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
  const [previewDelayMs, setPreviewDelayMs] = useState<number>(
    SHUTTER_MAINNET_REVEAL_BENCHMARK.medianMs,
  );
  const [simOverride, setSimOverride] = useState(false);

  // Run genuine pure-JS BLS12-381 proof against the committed Chiado Eon-16 fixture on first open
  useEffect(() => {
    try {
      setLabState(executeHistoricalProof(DEFAULT_MESSAGE));
    } catch {
      // Remain idle if environment blocks crypto
    }
  }, []);

  useEffect(() => {
    if (
      !labState?.decryptionTimestamp ||
      labState.decryptionKey != null ||
      labState.decryptedText != null
    ) {
      return;
    }
    const id = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [labState?.decryptionTimestamp, labState?.decryptionKey, labState?.decryptedText]);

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
      setSimOverride(false);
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
        liveKeyReleaseDelayMs: null,
        plaintextMatch: null,
        localDecryptError: null,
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

      // Freeze key release timing immediately upon HTTP 200 key arrival,
      // before local BLS12-381 decryption so local failures never masquerade as key delays.
      const measuredDelayMs =
        labState.decryptionTimestamp != null
          ? Math.max(0, Date.now() - labState.decryptionTimestamp * 1000)
          : null;
      const receivedKey = res.decryption_key;
      setSimOverride(false);

      let decryptedStr: string;
      let decMs: number;
      try {
        const tDec0 = performance.now();
        const decryptedHex = decryptData(labState.ciphertextHex, receivedKey);
        decMs = performance.now() - tDec0;
        decryptedStr = hexToUtf8(decryptedHex);
      } catch (decryptErr) {
        const reason =
          sanitizeErrorText(decryptErr instanceof Error ? decryptErr.message : String(decryptErr)) ??
          'Local BLS12-381 decryption failed.';
        setLabState((prev) => {
          if (!prev) return prev;
          const frozenDelayMs = prev.liveKeyReleaseDelayMs ?? measuredDelayMs;
          return {
            ...prev,
            decryptionKey: receivedKey,
            decryptedText: null,
            localDecryptMs: null,
            liveKeyReleaseDelayMs: frozenDelayMs,
            plaintextMatch: false,
            localDecryptError: reason,
            keyPollStatus: `Key received from Chiado in ${formatMs(frozenDelayMs)}; local decryption failed (${reason}).`,
          };
        });
        setLabError(`Key received from Chiado, but local decryption failed (${reason}).`);
        return;
      }

      setLabState((prev) => {
        if (!prev) return prev;
        const frozenDelayMs = prev.liveKeyReleaseDelayMs ?? measuredDelayMs;
        const matches = decryptedStr === prev.plaintext;
        return {
          ...prev,
          decryptionKey: receivedKey,
          decryptedText: decryptedStr,
          localDecryptMs: decMs,
          liveKeyReleaseDelayMs: frozenDelayMs,
          plaintextMatch: matches,
          localDecryptError: matches ? null : 'Decrypted plaintext did not match original message.',
          keyPollStatus: matches
            ? 'Key released by Chiado keypers and decrypted locally in browser.'
            : `Key received in ${formatMs(frozenDelayMs)}; local plaintext verification failed.`,
        };
      });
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
  const liveElapsedAfterUnlockMs =
    labState?.mode === 'live-chiado' && labState.decryptionTimestamp != null
      ? labState.liveKeyReleaseDelayMs != null
        ? labState.liveKeyReleaseDelayMs
        : (nowSec - labState.decryptionTimestamp) * 1000
      : null;
  const hasLiveDelaySignal = Boolean(
    labState?.mode === 'live-chiado' &&
      liveElapsedAfterUnlockMs != null &&
      liveElapsedAfterUnlockMs >= 0,
  );
  const isShowingLiveDelay = hasLiveDelaySignal && !simOverride;
  const activeDelayMs =
    isShowingLiveDelay && liveElapsedAfterUnlockMs != null
      ? liveElapsedAfterUnlockMs
      : previewDelayMs;
  const delayInfo = classifyRevealDelay(activeDelayMs, {
    keyReleased: isShowingLiveDelay
      ? labState?.decryptionKey != null || labState?.decryptedText != null
      : activeDelayMs < SHUTTER_REVEAL_DELAY_THRESHOLD_MS,
  });
  const delaySecondsExact = Math.max(0, activeDelayMs) / 1000;
  const delayGaugeAriaNow = Math.min(45, Math.round(delaySecondsExact));
  const delayGaugeRatio = Math.min(1, Math.max(0.03, Math.max(0, activeDelayMs) / 45_000));
  const delayGaugeTone =
    delayInfo.state === 'delayed'
      ? 'tone-warn'
      : delayInfo.state === 'normal'
        ? 'tone-ok'
        : 'tone-ink';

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

const REVEAL_DELAY_NOTICE_MS = 30_000; // Forum #1093: show delay notice if >30s past unlock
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
                  <span>Time to reveal</span>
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
              ) : labState?.localDecryptError != null || labState?.plaintextMatch === false ? (
                <div className="verified-banner error" role="status">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <AlertTriangle size={14} aria-hidden="true" />
                    <span>
                      {labState.decryptedText == null
                        ? 'Key Received, Local Decryption Failed'
                        : 'Key Received, Plaintext Mismatch'}
                    </span>
                  </span>
                  <span className="mono">
                    {labState.liveKeyReleaseDelayMs != null
                      ? formatMs(labState.liveKeyReleaseDelayMs)
                      : 'local err'}
                  </span>
                </div>
              ) : labState?.mode === 'live-chiado' ? (
                <div className="verified-banner pending" role="status">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <Clock size={14} aria-hidden="true" />
                    <span>
                      {remainingSec > 0
                        ? `Sealed for ${remainingSec}s`
                        : liveElapsedAfterUnlockMs != null &&
                            liveElapsedAfterUnlockMs >= SHUTTER_REVEAL_DELAY_THRESHOLD_MS
                          ? `Delayed key release (+${Math.floor(liveElapsedAfterUnlockMs / 1000)}s, 30s+)`
                          : liveElapsedAfterUnlockMs != null
                            ? `Unlock reached (+${Math.floor(liveElapsedAfterUnlockMs / 1000)}s), poll keyper`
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

              {/* Interactive / Live 30s Reveal Delay UX State Indicator (Forum #1093 + shutter-api#128) */}
              <div
                className={`delay-guard-well${delayInfo.exceedsThreshold ? ' is-delayed' : ''}`}
                role="region"
                aria-label="30-second reveal delay UX state indicator"
              >
                <div className="delay-guard-head">
                  <span className="delay-guard-title">
                    Reveal Delay Guard ({isShowingLiveDelay ? 'Live' : '30s Rule'})
                  </span>
                  <StatusBadge
                    tone={delayInfo.tone}
                    label={delayInfo.label}
                    icon={delayInfo.exceedsThreshold ? 'warn' : delayInfo.state === 'normal' ? 'check' : undefined}
                  />
                </div>

                <div
                  className="pill-group"
                  role="group"
                  aria-label="Inspect reveal delay states around the 30-second threshold"
                >
                  {DELAY_SIM_PRESETS.map((preset) => {
                    const active = !isShowingLiveDelay && previewDelayMs === preset.ms;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        className="pill-option"
                        aria-pressed={active}
                        onClick={() => {
                          setPreviewDelayMs(preset.ms);
                          setSimOverride(true);
                        }}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                  {hasLiveDelaySignal && (
                    <button
                      type="button"
                      className="pill-option"
                      aria-pressed={isShowingLiveDelay}
                      onClick={() => setSimOverride(false)}
                    >
                      Live ({formatMs(liveElapsedAfterUnlockMs)})
                    </button>
                  )}
                </div>

                <div className="delay-gauge" aria-label={`Reveal delay ${formatMs(activeDelayMs)} against 30s threshold`}>
                  <div
                    className="delay-gauge-track"
                    role="progressbar"
                    aria-label="Elapsed reveal delay relative to 45s scale (30s notice threshold)"
                    aria-valuenow={delayGaugeAriaNow}
                    aria-valuemin={0}
                    aria-valuemax={45}
                    aria-valuetext={`${delaySecondsExact.toFixed(1)}s elapsed (30s notice threshold)`}
                  >
                    <div className="delay-gauge-normal-band" aria-hidden="true" />
                    <div className="delay-gauge-threshold-tick" aria-hidden="true" />
                    <div
                      className={`delay-gauge-fill ${delayGaugeTone}`}
                      style={{ '--delay-ratio': delayGaugeRatio.toFixed(3) } as CSSProperties}
                    />
                  </div>
                  <div className="delay-gauge-axis">
                    <span>0s</span>
                    <span>4-15s normal</span>
                    <span className="delay-axis-threshold">30s notice</span>
                    <span>45s</span>
                  </div>
                </div>

                <p className="delay-guard-copy">{delayInfo.guidance}</p>

                <div className="delay-guard-refs">
                  <span className="mono tabular">
                    {isShowingLiveDelay ? 'Live elapsed' : 'Simulated preset'}: {formatMs(activeDelayMs)} / 30s threshold
                  </span>
                  <div className="delay-guard-links">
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
