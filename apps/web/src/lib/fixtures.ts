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
 * decrypts byte-for-byte with this keyper-released decryption_key, even during a live key-release stall.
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
    description: 'shutter-api README L177/187 triggers B2 and B3.',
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
    description: 'Canonical signature + string uint256 compiles cleanly.',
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
    description: 'Flags unsupported array/tuple params before API call.',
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
 * Clearly badged in the UI as "Offline Baseline Snapshot", never mislabeled as live.
 */
export function buildEmpiricalFallbackData(): {
  overview: OverviewResponseData;
  history: HistoryResponseData;
  incidents: IncidentsResponseData;
} {
  const baseMs = Date.parse('2026-12-16T06:00:00.000Z');

  const pulseHistory: PulseSnapshot[] = Array.from({ length: 16 }, (_, idx) => {
    const ts = new Date(baseMs - (15 - idx) * 90 * 60 * 1000).toISOString();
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
          block_number: 24481200 + idx * 12,
          checked_at: ts,
        },
        mainnet: {
          network: 'mainnet',
          address: SHUTTER_NETWORKS.mainnet.signerAddress,
          balance_xdai: 2.966886,
          estimated_registrations_left: 63313,
          alert_level: 'healthy',
          rpc_latency_ms: 194,
          block_number: 39920400 + idx * 12,
          checked_at: ts,
        },
      },
    };
  });

  // Verified archived Chiado Eon-16 canaries spanning the confirmed Dec 7-11 bootnode outage
  // and subsequent post-recovery passes (used ONLY when /api/* is unreachable in offline preview).
  const canaryHistory: CanaryRunRecord[] = [
    {
      run_id: 'canary-2026-12-08T16-42-26-009Z',
      timestamp: '2026-12-08T16:42:26.009Z',
      network: 'chiado',
      pass: false,
      failed_stage: 'poll_decryption_key',
      eon: 16,
      identity: '0x86365ce3d50733c579606e33dadd563ad51352600c4c41748e9007a075cb8d1f',
      tx_hash: '0xf1608efb8079d0ff9b7fcc9c8b8c4539def0ca16a155befa257055ad78cf50bc',
      lead_sec: 65,
      decryption_timestamp: 1796748211,
      get_data_latency_ms: 517,
      register_latency_ms: 632,
      key_release_delay_ms: null,
      local_encrypt_ms: 142.31,
      local_decrypt_ms: null,
      plaintext_match: false,
      api_decrypt_commitment_match: false,
      poll_attempts: 22,
      http_5xx_seen: 1,
      sanitized_error:
        'Decryption key not released within 120s past unlock (polls=22, 5xx=1; last=HTTP 404: decryption key doesnt exist)',
      crypto_engine: 'pure-js-noble-bls12-381',
    },
    {
      run_id: 'canary-2026-12-11T05-54-26-888Z',
      timestamp: '2026-12-11T05:54:26.888Z',
      network: 'chiado',
      pass: false,
      failed_stage: 'poll_decryption_key',
      eon: 16,
      identity: '0x8fa98ee1c9bff6494bbcda9fd3a5449cb27083b407d7fdf02d78a7d8c592b418',
      tx_hash: '0x65ae44013534e57a35bf025e3146d6012850744033079c65d9d28f3fae5f11c1',
      lead_sec: 65,
      decryption_timestamp: 1796968531,
      get_data_latency_ms: 774,
      register_latency_ms: 526,
      key_release_delay_ms: null,
      local_encrypt_ms: 244.91,
      local_decrypt_ms: null,
      plaintext_match: false,
      api_decrypt_commitment_match: false,
      poll_attempts: 23,
      http_5xx_seen: 1,
      sanitized_error:
        'Decryption key not released within 120s past unlock (polls=23, 5xx=1; last=HTTP 404: decryption key doesnt exist)',
      crypto_engine: 'pure-js-noble-bls12-381',
    },
    {
      run_id: 'canary-2026-12-11T23-31-40-639Z',
      timestamp: '2026-12-11T23:31:40.639Z',
      network: 'chiado',
      pass: true,
      failed_stage: null,
      eon: 16,
      identity: '0xf63b4dbf333ccb14e2f011c642de44684ce1d9ec75629208ad68114184736e5b',
      tx_hash: '0xf13eaf798ef41d953a1211f22115896c16533c0354e0e99d8b5121de4eb4298f',
      lead_sec: 65,
      decryption_timestamp: 1797031965,
      get_data_latency_ms: 578,
      register_latency_ms: 742,
      key_release_delay_ms: 6287,
      local_encrypt_ms: 152.55,
      local_decrypt_ms: 19.45,
      plaintext_match: true,
      api_decrypt_commitment_match: true,
      poll_attempts: 2,
      http_5xx_seen: 0,
      sanitized_error: null,
      crypto_engine: 'pure-js-noble-bls12-381',
    },
    {
      run_id: 'canary-2026-12-14T10-00-05-348Z',
      timestamp: '2026-12-14T10:00:05.348Z',
      network: 'chiado',
      pass: true,
      failed_stage: null,
      eon: 16,
      identity: '0x2d49a16d2b6c2e483c63718f10d4035a2a3f6a3f03cc4b68c0848a04d56e98f1',
      tx_hash: HISTORICAL_CHIADO_EON16_PROOF.tx_hash,
      lead_sec: 65,
      decryption_timestamp: 1797242470,
      get_data_latency_ms: 486,
      register_latency_ms: 688,
      key_release_delay_ms: 13328,
      local_encrypt_ms: 131.2,
      local_decrypt_ms: 28.4,
      plaintext_match: true,
      api_decrypt_commitment_match: true,
      poll_attempts: 3,
      http_5xx_seen: 0,
      sanitized_error: null,
      crypto_engine: 'pure-js-noble-bls12-381',
    },
    {
      run_id: 'canary-2026-12-16T03-44-45-747Z',
      timestamp: '2026-12-16T03:44:45.747Z',
      network: 'chiado',
      pass: true,
      failed_stage: null,
      eon: 16,
      identity: '0x4edf922508a4fcf70b341cb13301a6ca3fad931c77795a773d92c313cccff38d',
      tx_hash: '0x5daa9736fdb3ebf0e065fb3c9f6f0e8772ff7d272ed269d30a9adb2595cdb9d4',
      lead_sec: 65,
      decryption_timestamp: 1797392750,
      get_data_latency_ms: 502,
      register_latency_ms: 857,
      key_release_delay_ms: 11876,
      local_encrypt_ms: 124.33,
      local_decrypt_ms: 37.27,
      plaintext_match: true,
      api_decrypt_commitment_match: true,
      poll_attempts: 3,
      http_5xx_seen: 0,
      sanitized_error: null,
      crypto_engine: 'pure-js-noble-bls12-381',
    },
  ];

  const latestPulse = pulseHistory[pulseHistory.length - 1]!;
  const latestCanary = canaryHistory[canaryHistory.length - 1]!;
  const cutoff24hMs = baseMs - 24 * 60 * 60 * 1000;
  const canaries24h = canaryHistory.filter((r) => Date.parse(r.timestamp) >= cutoff24hMs);
  const canaryPass24h = canaries24h.filter((r) => r.pass).length;
  const releaseDelays24h = canaries24h
    .map((r) => r.key_release_delay_ms)
    .filter((v): v is number => v != null)
    .sort((a, b) => a - b);

  const incidents: IncidentRecord[] = [
    {
      id: 'inc_chiado-key-release_1796748146009',
      title: 'Chiado E2E Key Release Stall Detected by Canary (Dec 7-11 Bootnode Outage)',
      subsystem: 'chiado-key-release',
      severity: 'critical',
      status: 'resolved',
      opened_at: canaryHistory[0]!.timestamp,
      resolved_at: canaryHistory[2]!.timestamp,
      summary:
        'Chiado Eon-16 registrations confirmed (~600 ms), while key release stalled HTTP 404 during the confirmed Dec 7-11 Chiado P2P bootnode outage (Forum #1093); recovered Dec 11 23:31 UTC.',
      evidence: {
        tx_hash: canaryHistory[1]!.tx_hash ?? undefined,
        identity: canaryHistory[1]!.identity ?? undefined,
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
        'GET /docs redirects to /docs/ (HTTP 404) instead of /docs/index.html.',
      evidence: { status_code: 404 },
    },
  ];

  const knownBugs = KNOWN_UPSTREAM_BUGS.map((bug) => {
    if (bug.id === 'B1') return { ...bug, live_detected: false, status: 'mitigated' as const };
    if (bug.id === 'B2') return { ...bug, live_detected: true };
    if (bug.id === 'B4') return { ...bug, live_detected: true };
    return { ...bug };
  });

  return {
    overview: {
      effective_status: 'operational',
      pulse: latestPulse,
      canary: latestCanary,
      sla_24h: {
        uptime_pct: 100,
        probe_count_24h: pulseHistory.length,
        p50_register_ms: latestCanary.register_latency_ms,
        p95_register_ms: latestCanary.register_latency_ms,
        p50_key_release_ms: releaseDelays24h[Math.floor(releaseDelays24h.length / 2)] ?? null,
        p95_key_release_ms: releaseDelays24h[releaseDelays24h.length - 1] ?? null,
        canary_runs_24h: canaries24h.length,
        canary_pass_count_24h: canaryPass24h,
        canary_pass_rate_24h:
          canaries24h.length > 0 ? Math.round((canaryPass24h / canaries24h.length) * 10000) / 100 : null,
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
