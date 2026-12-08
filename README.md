# ShutterPulse — Independent Shutter API SLA Canary, BLS12-381 Workbench & Event-Trigger Conversion Suite

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

> **Live Deployment:** [https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev](https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev)  
> **Upstream Bugfix PR:** [shutter-network/shutter-api#144](https://github.com/shutter-network/shutter-api/pull/144)  
> **Operating Cost:** `$0 / month` (Cloudflare Workers Free Tier + GitHub Actions Public Repo + Public Gnosis/Chiado RPC)

**ShutterPulse** is an independent production-readiness telemetry suite, pure-JavaScript BLS12-381 threshold cryptography workbench, and Event-Trigger preflight studio built for operators and dApp teams evaluating or migrating onto the **Shutter API** (Chiado Staging & Gnosis Mainnet).

---

## Why ShutterPulse Exists

During live integration testing between Shutter API Chiado Staging and Gnosis Mainnet, five concrete developer-conversion blockers surfaced immediately:

| ID | Subsystem | Live Empirical Finding | ShutterPulse / Upstream Action |
| :-: | :--- | :--- | :--- |
| **B1** | Chiado Staging Eon-16 Key Release | Fresh registrations confirm on-chain, yet `GET /api/time/get_decryption_key` can remain `404` past unlock with intermittent `HTTP 500` fallback keyper refusals (reproducing `shutter-api#69`) and `502` responses. | Monitored continuously every 30 min via real BLS12-381 E2E Canary with stage attribution and automatic private-IP redaction. |
| **B2** | `POST /api/event/compile_trigger_definition` | Invalid JSON/schema emits unparseable concatenated multi-JSON (`[{"error":...}]{"description":...}{"description":...}`) crashing strict `JSON.parse()` clients. | Fixed upstream in **[shutter-network/shutter-api#144](https://github.com/shutter-network/shutter-api/pull/144)** (`go test` / `go vet` / `go build` passing) and handled safely via `parseShutterApiError()`. |
| **B3** | `shutter-api/README.md` (lines 177, 187) | Copy-pasted cURL example uses invalid Solidity syntax (`Transfer(indexed from address, ...)`) and integer `"number": 25433` instead of string `"25433"`. | Fixed upstream in **[#144](https://github.com/shutter-network/shutter-api/pull/144)** (0 line overlap with `#143`) and caught/auto-fixed deterministically in **Event-Trigger Studio**. |
| **B4** | Swagger `/docs` route | `GET /docs` redirects (`301`) to `/docs/` which returns `HTTP 404` (only `/docs/index.html` returns `200`). | Tracked continuously in ShutterPulse's 15-minute endpoint probe matrix. |
| **B5** | `@shutter-network/shutter-sdk` v0.0.2 | Throws `Error("platform not supported.")` in Cloudflare Workers/Edge and requires manual `/blst.wasm` + `/blst.js` hosting (`1.1 MB` unpacked). | Mitigated via `@shutterpulse/crypto` — pure-JS `@noble/curves/bls12-381` (`31.88 KB` gzipped, `0` WASM, **`18/18` official SDK test vectors byte-for-byte PASS**). |

---

## Architecture (`$0/mo` Hybrid Telemetry + Client-Side Zero-Trust Crypto)

```text
┌────────────────────────────────────────────────────────────────────────────┐
│  Browser Workbench (apps/web, Vite + React 19 + @shutterpulse/crypto)     │
│  • 31.88 KB gzipped Pure-JS BLS12-381 (18/18 official SDK vectors PASS)   │
│  • Zero server trust: encrypt/decrypt runs locally in browser (~13–35 ms) │
└───────────────────────────────┬────────────────────────────────────────────┘
                                │ Same-Origin /api/*
                                ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  Cloudflare Worker (apps/worker, 12.95 KB gzipped, < 2 ms CPU)            │
│  • 15-min Cron (96/day): Chiado API health, B2/B4 regression probes,      │
│    and RPC-Only Chiado + Mainnet API Signer xDAI balance & runway monitor │
│  • KV Budget: <= 308 writes/day (69.2% free-tier headroom)                │
│  • Mainnet API Quota Protected: ZERO automated Mainnet Shutter API writes │
└───────────────────────────────▲────────────────────────────────────────────┘
                                │ Signed POST /api/canary/ingest (every 30m)
┌───────────────────────────────┴────────────────────────────────────────────┐
│  GitHub Actions Scheduled E2E Canary (.github/workflows/canary.yml)       │
│  • Real BLS12-381 register_identity -> get_data -> local encryptData ->   │
│    unlock poll -> local decryptData + /api/decrypt_commitment cross-check │
│  • Strict private-IP sanitization before storage                          │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## Workspace Structure & Local Verification

- `packages/crypto` (`@shutterpulse/crypto`): Pure-JS BLS12-381 threshold encryption/decryption matching all **18/18 official `@shutter-network/shutter-sdk` test vectors** (`23/23` tests passing).
- `packages/shared` (`@shutterpulse/shared`): Shared TypeScript contracts, deterministic Solidity `eventSig` preflight linter & auto-fixer, `parseShutterApiError()` multi-JSON recovery, and IP sanitizer (`10/10` tests passing).
- `apps/worker`: Cloudflare Worker REST API + 15-minute Cron + KV ring buffers + incident state machine (`6/6` tests passing, `12.95 KB` gzipped, `0` BLS12-381 imports).
- `apps/web`: 4-view precision instrument UI (`Live SLA Pulse`, `BLS12-381 Workbench`, `Event-Trigger Studio`, `Production Readiness Ledger`).
- `scripts/canary-runner.mjs`: Standalone Node 20+ real BLS12-381 E2E canary runner.

```bash
npm ci
npm run build:packages
npm run test:all
npm run check:bundle
npm --workspace apps/web run build
```

---

## Security, Privacy & Attribution

- **Zero Secrets in Repo:** Canary ingest authentication uses Cloudflare Worker + GitHub Actions secrets only.
- **No Raw Internal IP Exposure:** All upstream error strings are scrubbed of private/internal IPv4/IPv6 addresses and `dial tcp <host>:<port>` endpoints prior to persistence.
- **Mainnet API Quota Protection:** Gnosis Mainnet API signer balance (`0x228D...46bc`) is monitored exclusively via free public JSON-RPC (`eth_getBalance`, `eth_gasPrice`, `eth_blockNumber`) without consuming Mainnet Shutter API rate limits.
- **Disclosure:** Built by **Quiet Ledger** with AI-assisted engineering under human direction and full live cryptographic & on-chain verification.
