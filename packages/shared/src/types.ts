// Locked Stage-2 Contract (Section 3.3) & API Response Schemas

export type ServiceStatus = 'operational' | 'degraded' | 'outage' | 'unknown';

export interface SignerBalanceSnapshot {
  network: 'chiado' | 'mainnet';
  address: string;
  balance_xdai: number;
  estimated_registrations_left: number; // balance / (46860 * gasPrice)
  alert_level: 'healthy' | 'warning' | 'critical'; // <0.5 warn, <0.1 critical
  rpc_latency_ms: number;
  block_number: number;
  checked_at: string;
}

export interface EndpointProbe {
  id: string;
  label: string;
  network: 'chiado' | 'mainnet';
  url: string;
  status_code: number;
  latency_ms: number;
  ok: boolean;
  note?: string;
}

export interface PulseSnapshot {
  timestamp: string;
  overall_status: ServiceStatus;
  chiado_eon: number | null;
  probes: EndpointProbe[];
  malformed_400_bug_present: boolean | null; // detects B2 live (null = inconclusive on 5xx/timeout)
  docs_slash_404_present: boolean | null; // detects B4 live (null = inconclusive on 5xx/timeout)
  signer_balances: {
    chiado: SignerBalanceSnapshot;
    mainnet: SignerBalanceSnapshot;
  };
}

export type CanaryFailedStage =
  | null
  | 'get_data'
  | 'encrypt'
  | 'register_identity'
  | 'poll_decryption_key'
  | 'decrypt'
  | 'verify_plaintext';

export interface CanaryRunRecord {
  run_id: string;
  timestamp: string;
  network: 'chiado';
  pass: boolean;
  failed_stage: CanaryFailedStage;
  eon: number | null;
  identity: string | null;
  tx_hash: string | null;
  lead_sec: number;
  decryption_timestamp: number | null;
  get_data_latency_ms: number | null;
  register_latency_ms: number | null;
  key_release_delay_ms: number | null;
  local_encrypt_ms: number | null;
  local_decrypt_ms: number | null;
  plaintext_match: boolean;
  api_decrypt_commitment_match: boolean;
  poll_attempts: number;
  http_5xx_seen: number;
  sanitized_error: string | null; // NEVER contains raw internal IPs!
  crypto_engine: 'pure-js-noble-bls12-381';
}

export type IncidentSubsystem =
  | 'chiado-key-release'
  | 'chiado-api'
  | 'event-compiler'
  | 'signer-balance'
  | 'swagger-docs';

export interface IncidentRecord {
  id: string;
  title: string;
  subsystem: IncidentSubsystem;
  severity: 'critical' | 'warning' | 'info';
  status: 'open' | 'resolved';
  opened_at: string;
  resolved_at: string | null;
  summary: string;
  evidence?: {
    tx_hash?: string;
    identity?: string;
    status_code?: number;
  };
}

export interface KnownBugRecord {
  id: 'B1' | 'B2' | 'B3' | 'B4' | 'B5';
  title: string;
  target: string;
  severity: 'critical' | 'warning' | 'info';
  status: 'active' | 'mitigated' | 'pr-ready' | 'tracked';
  summary: string;
  live_detected: boolean | null;
  upstream_ref: string;
}

export interface SlaSummary24h {
  uptime_pct: number | null;
  probe_count_24h: number;
  p50_register_ms: number | null;
  p95_register_ms: number | null;
  p50_key_release_ms: number | null;
  p95_key_release_ms: number | null;
  canary_runs_24h: number;
  canary_pass_count_24h: number;
  canary_pass_rate_24h: number | null;
}

export interface SlaDailyRollupBucket {
  date: string; // UTC YYYY-MM-DD
  pulseSamples: number;
  chiadoHealthySamples: number;
  chiado5xxSamples: number;
  mainnetHealthySamples: number;
  canaryRuns: number;
  canaryDecryptedRuns: number;
  canaryStalledRuns: number;
  avgChiadoLatencyMs: number | null;
  chiadoSignerMinXdai: number | null;
  mainnetSignerMinXdai: number | null;
  b2ConfirmedCount: number;
  b2InconclusiveCount: number;
}

export interface SlaCumulativeSummary {
  days_tracked: number;
  from_date: string | null;
  to_date: string | null;
  total_pulse_samples: number;
  chiado_healthy_samples: number;
  chiado_5xx_samples: number;
  chiado_uptime_pct: number | null;
  total_canary_runs: number;
  canary_decrypted_runs: number;
  canary_stalled_runs: number;
  b2_confirmed_count: number;
  b2_inconclusive_count: number;
}

export interface SlaExportDataset {
  schemaVersion: 'shutterpulse-sla-v1';
  generatedAt: string;
  service: 'shutterpulse';
  dailyRollup: SlaDailyRollupBucket[];
  recentPulses: PulseSnapshot[];
  recentCanaries: CanaryRunRecord[];
  currentRunway: PulseSnapshot['signer_balances'] | null;
}

export interface OverviewResponseData {
  effective_status: ServiceStatus;
  pulse: PulseSnapshot | null;
  canary: CanaryRunRecord | null;
  sla_24h: SlaSummary24h;
  sla_cumulative?: SlaCumulativeSummary;
  incidents: IncidentRecord[];
  signer_balances: PulseSnapshot['signer_balances'] | null;
  known_bugs: KnownBugRecord[];
}

export interface HistoryResponseData {
  hours: number;
  pulse_history: PulseSnapshot[];
  canary_history: CanaryRunRecord[];
}

export interface IncidentsResponseData {
  incidents: IncidentRecord[];
  known_bugs: KnownBugRecord[];
}

export interface ApiSuccess<T> {
  ok: true;
  generated_at: string;
  data: T;
}

export interface ApiError {
  ok: false;
  generated_at: string;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;

export const ESTIMATED_REGISTER_GAS = 46860n;

export const SHUTTER_NETWORKS = {
  chiado: {
    network: 'chiado' as const,
    apiBase: 'https://shutter-api.chiado.staging.shutter.network/api',
    docsBase: 'https://shutter-api.chiado.staging.shutter.network/docs',
    signerAddress: '0xd150bbf86C686de1a25820A94c2C2397e0bC54ab',
    registryContract: '0x2693a4Fb363AdD4356e6b80Ac5A27fF05FeA6D9F',
    rpcUrl: 'https://rpc.chiadochain.net',
    explorerTxBase: 'https://gnosis-chiado.blockscout.com/tx/',
  },
  mainnet: {
    network: 'mainnet' as const,
    apiBase: 'https://shutter-api.shutter.network/api',
    docsBase: 'https://shutter-api.shutter.network/docs',
    signerAddress: '0x228DefCF37Da29475F0EE2B9E4dfAeDc3b0746bc',
    registryContract: '0x694e5de9345d39C148DA90e6939A3fd2142267D9',
    rpcUrl: 'https://rpc.gnosischain.com',
    explorerTxBase: 'https://gnosis.blockscout.com/tx/',
  },
} as const;

export const KNOWN_UPSTREAM_BUGS: readonly KnownBugRecord[] = [
  {
    id: 'B1',
    title: 'Chiado Staging Eon-16 Key Release Stall & 500/502 Fallback Refusals',
    target: 'shutter-api.chiado.staging.shutter.network (/api/time/get_decryption_key)',
    severity: 'critical',
    status: 'active',
    summary:
      'Fresh registrations confirm on-chain, yet decryption keys can stay 404 past decryptionTimestamp with intermittent 500 fallback keyper refusals and 502 responses.',
    live_detected: null,
    upstream_ref: 'shutter-network/shutter-api#69',
  },
  {
    id: 'B2',
    title: 'Malformed Concatenated Multi-JSON on HTTP 400 Event Compile Errors',
    target: 'shutter-network/shutter-api (internal/service/crypto.go & internal/middleware/error.go)',
    severity: 'warning',
    status: 'pr-ready',
    summary:
      'POST /api/event/compile_trigger_definition does not return on ShouldBindJSON error and double-writes JSON via ctx.JSON + ErrorHandler loop, crashing strict JSON.parse() clients.',
    live_detected: null,
    upstream_ref: 'https://github.com/shutter-network/shutter-api/pull/144',
  },
  {
    id: 'B3',
    title: 'README Event-Trigger cURL Example Fails Compile Validation',
    target: 'shutter-network/shutter-api/README.md (lines 177, 187)',
    severity: 'warning',
    status: 'pr-ready',
    summary:
      'README uses invalid Solidity parameter order ("indexed from address") and literal integer "number": 25433 instead of string "25433".',
    live_detected: true,
    upstream_ref: 'https://github.com/shutter-network/shutter-api/pull/144',
  },
  {
    id: 'B4',
    title: 'Swagger /docs Redirect Lands on HTTP 404 (/docs/ vs /docs/index.html)',
    target: 'shutter-api /docs -> /docs/ -> /docs/index.html',
    severity: 'info',
    status: 'tracked',
    summary:
      'GET /docs 301-redirects to /docs/, which responds HTTP 404 instead of serving Swagger UI at /docs/index.html.',
    live_detected: null,
    upstream_ref: 'shutter-network/shutter-api Swagger route',
  },
  {
    id: 'B5',
    title: 'shutter-sdk v0.0.2 Fails in Edge/Workers & Requires Manual WASM Hosting',
    target: '@shutter-network/shutter-sdk (src/crypto/get-blst.ts:26)',
    severity: 'warning',
    status: 'mitigated',
    summary:
      'Throws "platform not supported." in Cloudflare Workers/Edge and bundles ~1.1 MB unpacked WASM/glue; mitigated in ShutterPulse via 31 KB gzipped pure-JS @noble/curves engine.',
    live_detected: true,
    upstream_ref: 'shutter-network/shutter-sdk',
  },
] as const;
