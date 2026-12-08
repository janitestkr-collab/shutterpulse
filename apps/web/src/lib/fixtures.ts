import { KNOWN_UPSTREAM_BUGS, SHUTTER_NETWORKS } from '@shutterpulse/shared';
import type {
  CanaryRunRecord,
  HistoryResponseData,
  IncidentRecord,
  IncidentsResponseData,
  OverviewResponseData,
  PulseSnapshot,
} from '../types';

/**
 * Verified Stage-2 Chiado Eon-16 cryptographic interoperability proof.
 * Real live Chiado Eon-16 eon_key, on-chain registered identity, tx hash, and keyper-released decryption_key.
 * Because BLS12-381 IBE is identity-bound, any plaintext encrypted locally to this identity + eon_key
 * decrypts byte-for-byte with this keyper-released decryption_key — even during a live key-release stall.
 */
export const HISTORICAL_CHIADO_EON16_PROOF = {
  network: 'chiado' as const,
  eon: 16,
  block: 24325416,
  tx_hash: '0x33073c89101e33f2cb6e807e4a5bf3800c6e406a03758f8aa515d8f53a2e8eb7',
  identity: '0x8bfea870be1d7e50e1098b0aaa63f1756af68c249397a14ad383562b65b91881',
  eon_key:
    '0x8675347b53e2b1f0941b7ea6f0f89f6d3118deaf7452fd90a9d17fa6b4469d80895ba035420c2e19b7c5a95788ed23670dda180842f56c49690e8114a3bfd56d2b0d5e9e89568442902464fb2e44176629c0abea9d18d3142913ba607b0c6b7c',
  decryption_key:
    '0xacb99f2aa2711b7fba6bea564d4f212978bb37b3ed54e4fb63fbb07a87044dc0ff9b8be20212596ea79170f1ba231867',
  explorerUrl: `${SHUTTER_NETWORKS.chiado.explorerTxBase}0x33073c89101e33f2cb6e807e4a5bf3800c6e406a03758f8aa515d8f53a2e8eb7`,
} as const;

export interface EventStudioPreset {
  id: 'readme-broken' | 'erc20-valid' | 'unsupported-array-tuple';
  label: string;
  badge: string;
  badgeTone: 'danger' | 'success' | 'warning';
  description: string;
  rawJson: string;
}

export const EVENT_STUDIO_PRESETS: readonly EventStudioPreset[] = [
  {
    id: 'readme-broken',
    label: 'Broken Official README Example',
    badge: 'Catches B2 + B3',
    badgeTone: 'danger',
    description:
      'Exact payload from shutter-api/README.md lines 177 & 187. Contains reversed Solidity parameter order ("indexed from address") and literal integer "number": 25433 — triggers HTTP 400 + corrupted multi-JSON on live Shutter API.',
    rawJson: JSON.stringify(
      {
        contract: '0x3465a347342B72BCf800aBf814324ba4a803c32b',
        eventSig: 'event Transfer(indexed from address, indexed to address, uint256 amount)',
        arguments: [
          {
            name: 'from',
            op: 'eq',
            bytes: '0x456d9347342B72BCf800bBf117391ac2f807c6bF',
          },
          {
            name: 'amount',
            op: 'gte',
            number: 25433,
          },
        ],
      },
      null,
      2,
    ),
  },
  {
    id: 'erc20-valid',
    label: 'Valid ERC-20 Transfer Threshold',
    badge: 'Compile-Ready',
    badgeTone: 'success',
    description:
      'Canonical Solidity signature with type before indexed modifier and decimal string "25433" for non-indexed uint256 threshold comparison.',
    rawJson: JSON.stringify(
      {
        contract: '0x3465a347342B72BCf800aBf814324ba4a803c32b',
        eventSig: 'event Transfer(address indexed from, address indexed to, uint256 amount)',
        arguments: [
          {
            name: 'from',
            op: 'eq',
            bytes: '0x456d9347342B72BCf800bBf117391ac2f807c6bF',
          },
          {
            name: 'amount',
            op: 'gte',
            number: '25433',
          },
        ],
      },
      null,
      2,
    ),
  },
  {
    id: 'unsupported-array-tuple',
    label: 'Unsupported Array / Tuple Trap',
    badge: 'Keyper Guard',
    badgeTone: 'warning',
    description:
      'Demonstrates proactive client-side rejection of array and inline tuple/struct event parameters before submission (known Shutter keyper limitation).',
    rawJson: JSON.stringify(
      {
        contract: '0x3465a347342B72BCf800aBf814324ba4a803c32b',
        eventSig: 'event BatchSettlement(address indexed trader, uint256[] amounts, (address token, uint256 minOut) order)',
        arguments: [
          {
            name: 'trader',
            op: 'eq',
            bytes: '0x456d9347342B72BCf800bBf117391ac2f807c6bF',
          },
        ],
      },
      null,
      2,
    ),
  },
];

/**
 * Honest empirical Stage-2 baseline fixture used ONLY if /api/* is unreachable
 * (e.g. standalone static bundle preview without Worker mounted).
 * Clearly badged in the UI as "Offline Baseline Snapshot" — never mislabeled as live.
 */
export function buildEmpiricalFallbackData(): {
  overview: OverviewResponseData;
  history: HistoryResponseData;
  incidents: IncidentsResponseData;
} {
  const baseMs = Date.parse('2026-12-08T16:05:00.000Z');

  const pulseHistory: PulseSnapshot[] = Array.from({ length: 16 }, (_, idx) => {
    const ts = new Date(baseMs - (15 - idx) * 15 * 60 * 1000).toISOString();
    const getDataLat = 310 + ((idx * 47) % 190);
    const compileLat = 165 + ((idx * 29) % 95);
    return {
      timestamp: ts,
      overall_status: 'operational',
      chiado_eon: 16,
      malformed_400_bug_present: true,
      docs_slash_404_present: true,
      probes: [
        {
          id: 'chiado_get_data',
          label: 'Chiado Encryption Data',
          network: 'chiado',
          url: `${SHUTTER_NETWORKS.chiado.apiBase}/time/get_data_for_encryption`,
          status_code: 200,
          latency_ms: getDataLat,
          ok: true,
          note: 'CORS: *',
        },
        {
          id: 'chiado_event_compile_valid',
          label: 'Chiado Event Trigger Compile',
          network: 'chiado',
          url: `${SHUTTER_NETWORKS.chiado.apiBase}/event/compile_trigger_definition`,
          status_code: 200,
          latency_ms: compileLat,
          ok: true,
        },
        {
          id: 'chiado_event_compile_b2_check',
          label: 'Event Compile Error JSON Integrity (B2)',
          network: 'chiado',
          url: `${SHUTTER_NETWORKS.chiado.apiBase}/event/compile_trigger_definition`,
          status_code: 400,
          latency_ms: 142 + ((idx * 17) % 45),
          ok: false,
          note: 'B2 active: HTTP 400 concatenated 3 JSON payloads',
        },
        {
          id: 'chiado_docs_slash',
          label: 'Swagger /docs/ Trailing Slash (B4)',
          network: 'chiado',
          url: `${SHUTTER_NETWORKS.chiado.docsBase}/`,
          status_code: 404,
          latency_ms: 98 + ((idx * 13) % 30),
          ok: false,
          note: 'B4: /docs/ returns 404 instead of Swagger index',
        },
        {
          id: 'chiado_docs_index',
          label: 'Swagger /docs/index.html',
          network: 'chiado',
          url: `${SHUTTER_NETWORKS.chiado.docsBase}/index.html`,
          status_code: 200,
          latency_ms: 112 + ((idx * 11) % 36),
          ok: true,
        },
      ],
      signer_balances: {
        chiado: {
          network: 'chiado',
          address: SHUTTER_NETWORKS.chiado.signerAddress,
          balance_xdai: 3.726083,
          estimated_registrations_left: 79515,
          alert_level: 'healthy',
          rpc_latency_ms: 168,
          block_number: 24373361 + idx * 12,
          checked_at: ts,
        },
        mainnet: {
          network: 'mainnet',
          address: SHUTTER_NETWORKS.mainnet.signerAddress,
          balance_xdai: 2.966886,
          estimated_registrations_left: 63313,
          alert_level: 'healthy',
          rpc_latency_ms: 194,
          block_number: 39812400 + idx * 12,
          checked_at: ts,
        },
      },
    };
  });

  const canaryHistory: CanaryRunRecord[] = [
    {
      run_id: 'canary-chiado-20261208-1400',
      timestamp: new Date(baseMs - 120 * 60 * 1000).toISOString(),
      network: 'chiado',
      pass: true,
      failed_stage: null,
      eon: 16,
      identity: HISTORICAL_CHIADO_EON16_PROOF.identity,
      tx_hash: HISTORICAL_CHIADO_EON16_PROOF.tx_hash,
      lead_sec: 65,
      decryption_timestamp: Math.floor((baseMs - 120 * 60 * 1000) / 1000) + 65,
      get_data_latency_ms: 412,
      register_latency_ms: 824,
      key_release_delay_ms: 4210,
      local_encrypt_ms: 50.4,
      local_decrypt_ms: 34.1,
      plaintext_match: true,
      api_decrypt_commitment_match: true,
      poll_attempts: 3,
      http_5xx_seen: 0,
      sanitized_error: null,
      crypto_engine: 'pure-js-noble-bls12-381',
    },
    {
      run_id: 'canary-chiado-20261208-1530',
      timestamp: new Date(baseMs - 30 * 60 * 1000).toISOString(),
      network: 'chiado',
      pass: false,
      failed_stage: 'poll_decryption_key',
      eon: 16,
      identity: '0x1042a88264b7d01c48028d85b7501ef883003c40031817d91400238e125f294b',
      tx_hash: '0xb4295013ee49e229916ea33b1bb9c9485c9c19b6478e42c7466f81439a946fdd',
      lead_sec: 20,
      decryption_timestamp: Math.floor((baseMs - 30 * 60 * 1000) / 1000) + 20,
      get_data_latency_ms: 758,
      register_latency_ms: 891,
      key_release_delay_ms: null,
      local_encrypt_ms: 51.9,
      local_decrypt_ms: null,
      plaintext_match: false,
      api_decrypt_commitment_match: false,
      poll_attempts: 58,
      http_5xx_seen: 2,
      sanitized_error: 'HTTP 404 decryption key does not exist (>300s past decryptionTimestamp)',
      crypto_engine: 'pure-js-noble-bls12-381',
    },
    {
      run_id: 'canary-chiado-20261208-1600',
      timestamp: new Date(baseMs - 5 * 60 * 1000).toISOString(),
      network: 'chiado',
      pass: false,
      failed_stage: 'poll_decryption_key',
      eon: 16,
      identity: '0x991f6d21cb6f407afdc4b361b8cd55c8eac206219077ef8739da6a9560f83030',
      tx_hash: '0x85f656fc1b2f8dd3bc518e8cc8c785a39b23c98037437cedc94cfa4022b83256',
      lead_sec: 65,
      decryption_timestamp: Math.floor((baseMs - 5 * 60 * 1000) / 1000) + 65,
      get_data_latency_ms: 904,
      register_latency_ms: 808,
      key_release_delay_ms: null,
      local_encrypt_ms: 51.8,
      local_decrypt_ms: null,
      plaintext_match: false,
      api_decrypt_commitment_match: false,
      poll_attempts: 42,
      http_5xx_seen: 3,
      sanitized_error:
        'Key release stalled >120s past decryptionTimestamp; upstream HTTP 500 dial tcp [redacted-endpoint]: connect: connection refused & HTTP 502 Bad Gateway',
      crypto_engine: 'pure-js-noble-bls12-381',
    },
  ];

  const latestPulse = pulseHistory[pulseHistory.length - 1]!;
  const latestCanary = canaryHistory[canaryHistory.length - 1]!;

  const incidents: IncidentRecord[] = [
    {
      id: 'inc_chiado-key-release_1796745600000',
      title: 'Chiado E2E Key Release Stall Detected by Canary',
      subsystem: 'chiado-key-release',
      severity: 'critical',
      status: 'open',
      opened_at: canaryHistory[1]!.timestamp,
      resolved_at: null,
      summary:
        'Fresh Chiado Eon-16 registrations confirm on-chain (~808–891 ms), but GET /api/time/get_decryption_key remains HTTP 404 >120s past decryptionTimestamp with intermittent HTTP 500 fallback keyper refusals (internal endpoint redacted) and HTTP 502 responses.',
      evidence: {
        tx_hash: latestCanary.tx_hash ?? undefined,
        identity: latestCanary.identity ?? undefined,
        status_code: 404,
      },
    },
    {
      id: 'inc_swagger-docs_1796730000000',
      title: 'Swagger /docs/ Trailing Slash Redirect Returns HTTP 404',
      subsystem: 'swagger-docs',
      severity: 'info',
      status: 'open',
      opened_at: new Date(baseMs - 240 * 60 * 1000).toISOString(),
      resolved_at: null,
      summary:
        'GET /docs 301-redirects to /docs/, which returns HTTP 404 instead of serving Swagger UI at /docs/index.html.',
      evidence: { status_code: 404 },
    },
  ];

  const knownBugs = KNOWN_UPSTREAM_BUGS.map((bug) => {
    if (bug.id === 'B1') return { ...bug, live_detected: true, status: 'active' as const };
    if (bug.id === 'B2') return { ...bug, live_detected: true };
    if (bug.id === 'B4') return { ...bug, live_detected: true };
    return { ...bug };
  });

  return {
    overview: {
      effective_status: 'degraded',
      pulse: latestPulse,
      canary: latestCanary,
      sla_24h: {
        uptime_pct: 100,
        probe_count_24h: pulseHistory.length,
        p50_register_ms: 824,
        p95_register_ms: 891,
        p50_key_release_ms: 4210,
        p95_key_release_ms: 4210,
        canary_runs_24h: canaryHistory.length,
        canary_pass_count_24h: 1,
        canary_pass_rate_24h: 33.33,
      },
      incidents: incidents.filter((i) => i.status === 'open'),
      signer_balances: latestPulse.signer_balances,
      known_bugs: knownBugs,
    },
    history: {
      hours: 24,
      pulse_history: pulseHistory,
      canary_history: canaryHistory,
    },
    incidents: {
      incidents,
      known_bugs: knownBugs,
    },
  };
}
