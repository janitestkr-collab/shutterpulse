# ShutterPulse — Independent Shutter API SLA Canary, Pure-JS BLS12-381 Workbench & Event-Trigger Conversion Suite

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Local Verification](https://img.shields.io/badge/Verification-npm%20run%20test%3Aall-059669.svg)](#workspace-structure--local-verification)

> **Live Deployment:** [https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev](https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev)  
> **Reproducible SLA Dataset Export:** [Download CSV (`/api/export/sla?format=csv`)](https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev/api/export/sla?format=csv) · [JSON (`/api/export/sla?format=json`)](https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev/api/export/sla?format=json)  
> **Historical Conversion Audit (6-Slide PDF, Dec 2026 snapshot):** [`docs/ShutterPulse-Conversion-Audit.pdf`](docs/ShutterPulse-Conversion-Audit.pdf) · [Direct PDF Mirror (`v1.2.0`)](https://github.com/janitestkr-collab/shutterpulse/releases/download/v1.2.0/ShutterPulse-Conversion-Audit.pdf) *(point-in-time audit predating the Dec 17 R2 evidence export & refresh script; see live endpoints above for current counts)*<br>
> **Upstream Bugfix PR:** [shutter-network/shutter-api#144](https://github.com/shutter-network/shutter-api/pull/144) *(0-line overlap with `#143`/`#141`/`#137`)*  
> **Operating Cost:** `$0 / month` (Cloudflare Workers Free Tier + GitHub Actions Public Repo + Public Gnosis/Chiado RPC)

**ShutterPulse** is an independent production-readiness telemetry suite, pure-JavaScript BLS12-381 threshold cryptography workbench, and Event-Trigger preflight studio built for operators and dApp teams evaluating or migrating onto the **Shutter API** (active Chiado Staging API set → Gnosis Mainnet, distinct from the Nov 25 retired encrypted-mempool keypers).

---

## System Architecture (`$0/mo` Hybrid Telemetry + Zero-Trust Client Crypto)

![ShutterPulse Architecture](docs/architecture.svg)

---

## Why ShutterPulse Exists (Empirical Blockers `B1–B5`)

During live integration testing on Shutter API Chiado Staging (with Gnosis Mainnet limited to read-only RPC signer-balance checks), five concrete developer-conversion blockers surfaced:

| ID | Subsystem | Live Empirical Finding | ShutterPulse / Upstream Action |
| :-: | :--- | :--- | :--- |
| **B1** | Chiado Staging Eon-16 Key Release | Fresh registrations confirm on-chain, yet `GET /api/time/get_decryption_key` can remain `404` past unlock with intermittent `HTTP 500` fallback keyper refusals (`shutter-api#69`) and `502` bursts. | Observed via scheduled 15m Worker probes and scheduled hourly GitHub Actions BLS12-381 E2E Canaries (`17 * * * *`; schedules do not guarantee uninterrupted execution), 14-day cumulative KV rollup, CSV/JSON SLA export, and private-IP scrubbing. |
| **B2** | `POST /api/event/compile_trigger_definition` | Invalid JSON/schema emits unparseable concatenated triple-JSON (`[{"error":...}]{"description":...}{"description":...}`) crashing strict `JSON.parse()` clients. | Fix proposed in **[shutter-network/shutter-api#144](https://github.com/shutter-network/shutter-api/pull/144)** (`go test`/`vet`/`build` PASS locally; no upstream Docker integration test), tracked with **tri-state `5xx` inconclusive detection** (zero false-greens during `502` outages), and parsed safely via `parseShutterApiError()`. |
| **B3** | `shutter-api/README.md` (lines 177, 187) | Copy-pasted cURL example uses invalid Solidity syntax (`Transfer(indexed from address, ...)`) and integer `"number": 25433` instead of string `"25433"`. | Fix proposed in **[#144](https://github.com/shutter-network/shutter-api/pull/144)** (0 line overlap with `#143`) and caught/auto-fixed deterministically in **Event-Trigger Studio**. |
| **B4** | Swagger `/docs` route | `GET /docs` redirects (`301`) to `/docs/` which returns `HTTP 404` (only `/docs/index.html` returns `200`). | Tracked continuously with tri-state `boolean | null` probing (`Inconclusive` during upstream `5xx`). |
| **B5** | `@shutter-network/shutter-sdk` v0.0.2 | Throws `Error("platform not supported.")` in Cloudflare Workers/Edge and requires manual `/blst.wasm` + `/blst.js` hosting (`1.1 MB` unpacked). | Mitigated via `@shutterpulse/crypto` — pure-JS `@noble/curves/bls12-381` (`31.88 KB` gzipped, `0` WASM, **`18/18` official SDK vectors byte-for-byte PASS**). |

---

## Key Capabilities for Brainbot, Migrating dApps & DAO Delegates

- **RPC-Only Signer Runway (Complementing Merged `shutter-api#137`):** Continuously tracks Chiado (`0xd150...54ab`) and Gnosis Mainnet (`0x228D...46bc`) signer xDAI balances & estimated remaining registrations via public JSON-RPC without consuming Mainnet Shutter API rate limits.
- **Reproducible 14-Day Cumulative SLA Export (`GET /api/export/sla?format=csv|json`):** Survives 24h KV ring-buffer rotation (`<= 380 / 1,000` KV free-tier writes/day), applies RFC 4180 + OWASP CSV formula-injection neutralization + private-IP redaction, and provides one-click CSV/JSON downloads directly in the UI.
- **Zero False-Green Outage Reporting:** Tri-state `boolean | null` probing renders explicit amber `Inconclusive (Upstream 5xx)` badges whenever Chiado returns HTTP `502`/`503` instead of falsely marking `B2`/`B4` resolved.

---

## Workspace Structure & Local Verification

- `packages/crypto` (`@shutterpulse/crypto`): Pure-JS BLS12-381 checked against **18 official `@shutter-network/shutter-sdk` test vectors** (verify with `npm run test:crypto`).
- `packages/shared` (`@shutterpulse/shared`): Shared types, 30s reveal-delay guidance, Solidity `eventSig` preflight auto-fixer, `parseShutterApiError()` multi-JSON recovery, IP redactor & `csvSafeCell` OWASP sanitizer (verify with `npm run test:shared`).
- `apps/worker`: Cloudflare Worker REST API + 15-min Cron + 14-day KV rollup + `/api/export/sla` + `/api/report/r2-evidence.json` + incident state machine (verify with `npm run test:worker` and `npm run check:bundle`; enforced `<= 20 KB` gzip budget, `0` BLS12-381 imports).
- `apps/web`: 4-view precision instrument UI (`Live SLA Pulse`, `BLS12-381 Workbench`, `Event-Trigger Studio`, `Production Readiness Ledger`) with `0px` mobile overflow at `360px`.
- `docs/`: `architecture.svg`, `ShutterPulse-Conversion-Audit.pdf` (Dec 2026 historical snapshot), and Round 2 submission draft (`SHUTTER_R2_SUBMISSION_DRAFT.md`).
- `scripts/`: `canary-runner.mjs`, `dispatch-canary.mjs`, and zero-key R2 draft verifier (`refresh-r2-draft-stats.mjs` + `refresh-r2-draft-stats.test.mjs`).

```bash
npm ci
npm run build:packages
npm run test:all
node --test scripts/refresh-r2-draft-stats.test.mjs
npm run check:bundle
npm --workspace apps/web run build
node scripts/refresh-r2-draft-stats.mjs
node scripts/refresh-r2-draft-stats.mjs --check
```

---

## Security, Privacy & Attribution

- **Zero Secrets in Repo:** Canary ingest authentication uses Cloudflare Worker + GitHub Actions secrets only.
- **No Raw Internal IP Exposure:** All upstream error strings and CSV/JSON exports are scrubbed of private/internal IPv4/IPv6 addresses and `dial tcp <host>:<port>` endpoints prior to persistence.
- **Mainnet API Quota Protection:** Gnosis Mainnet API signer balance (`0x228D...46bc`) is monitored exclusively via free public JSON-RPC (`eth_getBalance`, `eth_gasPrice`, `eth_blockNumber`) without consuming Mainnet Shutter API rate limits.
- **Disclosure (as of Dec 17, 2026):** Built by **Quiet Ledger** (`janitestkr-collab`) with AI-assisted engineering under human supervision. Verification scope covers local crypto/shared/worker/script tests, Chiado staging canary runs, and read-only Gnosis Mainnet RPC signer-balance checks (no upstream deployment or Docker integration test of Go PR `#144`). `0 SHU` held; `$0` prior funding.
