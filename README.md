# ShutterPulse — Independent Shutter API SLA Canary, Pure-JS BLS12-381 Workbench & Event-Trigger Conversion Suite

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Tests: 46/46 PASS](https://img.shields.io/badge/Tests-46%2F46%20PASS-059669.svg)](#workspace-structure--local-verification)

> **Live Deployment:** [https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev](https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev)  
> **Reproducible SLA Dataset Export:** [Download CSV (`/api/export/sla?format=csv`)](https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev/api/export/sla?format=csv) · [JSON (`/api/export/sla?format=json`)](https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev/api/export/sla?format=json)  
> **Executive Conversion Audit (6-Slide PDF):** [`docs/ShutterPulse-Conversion-Audit.pdf`](docs/ShutterPulse-Conversion-Audit.pdf) · [Direct PDF Mirror (`v1.2.0`)](https://github.com/janitestkr-collab/shutterpulse/releases/download/v1.2.0/ShutterPulse-Conversion-Audit.pdf)  
> **Upstream Bugfix PR:** [shutter-network/shutter-api#144](https://github.com/shutter-network/shutter-api/pull/144) *(0-line overlap with `#143`/`#141`/`#137`)*  
> **Operating Cost:** `$0 / month` (Cloudflare Workers Free Tier + GitHub Actions Public Repo + Public Gnosis/Chiado RPC)

**ShutterPulse** is an independent production-readiness telemetry suite, pure-JavaScript BLS12-381 threshold cryptography workbench, and Event-Trigger preflight studio built for operators and dApp teams evaluating or migrating onto the **Shutter API** (active Chiado Staging API set → Gnosis Mainnet, distinct from the Nov 25 retired encrypted-mempool keypers).

---

## System Architecture (`$0/mo` Hybrid Telemetry + Zero-Trust Client Crypto)

![ShutterPulse Architecture](docs/architecture.svg)

---

## Why ShutterPulse Exists (Empirical Blockers `B1–B5`)

During live integration testing between Shutter API Chiado Staging and Gnosis Mainnet, five concrete developer-conversion blockers surfaced immediately:

| ID | Subsystem | Live Empirical Finding | ShutterPulse / Upstream Action |
| :-: | :--- | :--- | :--- |
| **B1** | Chiado Staging Eon-16 Key Release | Fresh registrations confirm on-chain, yet `GET /api/time/get_decryption_key` can remain `404` past unlock with intermittent `HTTP 500` fallback keyper refusals (`shutter-api#69`) and `502` bursts. | Monitored continuously via 15m Worker probes + hourly GitHub Actions real BLS12-381 E2E Canaries (`17 * * * *`), 14-day cumulative KV rollup, CSV/JSON SLA export, and private-IP scrubbing. |
| **B2** | `POST /api/event/compile_trigger_definition` | Invalid JSON/schema emits unparseable concatenated triple-JSON (`[{"error":...}]{"description":...}{"description":...}`) crashing strict `JSON.parse()` clients. | Fixed upstream in **[shutter-network/shutter-api#144](https://github.com/shutter-network/shutter-api/pull/144)** (`go test`/`vet`/`build` PASS), tracked with **tri-state `5xx` inconclusive detection** (zero false-greens during `502` outages), and parsed safely via `parseShutterApiError()`. |
| **B3** | `shutter-api/README.md` (lines 177, 187) | Copy-pasted cURL example uses invalid Solidity syntax (`Transfer(indexed from address, ...)`) and integer `"number": 25433` instead of string `"25433"`. | Fixed upstream in **[#144](https://github.com/shutter-network/shutter-api/pull/144)** (0 line overlap with `#143`) and caught/auto-fixed deterministically in **Event-Trigger Studio**. |
| **B4** | Swagger `/docs` route | `GET /docs` redirects (`301`) to `/docs/` which returns `HTTP 404` (only `/docs/index.html` returns `200`). | Tracked continuously with tri-state `boolean | null` probing (`Inconclusive` during upstream `5xx`). |
| **B5** | `@shutter-network/shutter-sdk` v0.0.2 | Throws `Error("platform not supported.")` in Cloudflare Workers/Edge and requires manual `/blst.wasm` + `/blst.js` hosting (`1.1 MB` unpacked). | Mitigated via `@shutterpulse/crypto` — pure-JS `@noble/curves/bls12-381` (`31.88 KB` gzipped, `0` WASM, **`18/18` official SDK vectors byte-for-byte PASS**). |

---

## Key Capabilities for Brainbot, Migrating dApps & DAO Delegates

- **RPC-Only Signer Runway (Complementing Merged `shutter-api#137`):** Continuously tracks Chiado (`0xd150...54ab`) and Gnosis Mainnet (`0x228D...46bc`) signer xDAI balances & estimated remaining registrations via public JSON-RPC without consuming Mainnet Shutter API rate limits.
- **Reproducible 14-Day Cumulative SLA Export (`GET /api/export/sla?format=csv|json`):** Survives 24h KV ring-buffer rotation (`<= 380 / 1,000` KV free-tier writes/day), applies RFC 4180 + OWASP CSV formula-injection neutralization + private-IP redaction, and provides one-click CSV/JSON downloads directly in the UI.
- **Zero False-Green Outage Reporting:** Tri-state `boolean | null` probing renders explicit amber `Inconclusive (Upstream 5xx)` badges whenever Chiado returns HTTP `502`/`503` instead of falsely marking `B2`/`B4` resolved.

---

## Workspace Structure & Local Verification (`46/46` Tests PASS)

- `packages/crypto` (`@shutterpulse/crypto`): Pure-JS BLS12-381 matching **18/18 official `@shutter-network/shutter-sdk` test vectors** (`23/23` tests PASS, `31.88 KB` gz).
- `packages/shared` (`@shutterpulse/shared`): Shared types, Solidity `eventSig` preflight auto-fixer, `parseShutterApiError()` multi-JSON recovery, IP redactor & `csvSafeCell` OWASP sanitizer (`11/11` tests PASS).
- `apps/worker`: Cloudflare Worker REST API + 15-min Cron + 14-day KV rollup + `/api/export/sla` + incident state machine (`12/12` tests PASS, **`16.31 KB` gzipped**, `< 2 ms` CPU, `0` BLS12-381 imports).
- `apps/web`: 4-view precision instrument UI (`Live SLA Pulse`, `BLS12-381 Workbench`, `Event-Trigger Studio`, `Production Readiness Ledger`) with `0px` mobile overflow at `360px`.
- `docs/`: `architecture.svg`, `ShutterPulse-Conversion-Audit.pdf`, and Round 2 submission pack (`SHUTTER_R2_SUBMISSION_DRAFT.md`).
- `scripts/canary-runner.mjs` & `scripts/dispatch-canary.mjs`: Standalone Node 20+ real BLS12-381 E2E canary & dispatch helper.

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
- **No Raw Internal IP Exposure:** All upstream error strings and CSV/JSON exports are scrubbed of private/internal IPv4/IPv6 addresses and `dial tcp <host>:<port>` endpoints prior to persistence.
- **Mainnet API Quota Protection:** Gnosis Mainnet API signer balance (`0x228D...46bc`) is monitored exclusively via free public JSON-RPC (`eth_getBalance`, `eth_gasPrice`, `eth_blockNumber`) without consuming Mainnet Shutter API rate limits.
- **Disclosure:** Built by **Quiet Ledger** (`janitestkr-collab`) with AI-assisted engineering under human supervision and full live cryptographic, Go, and on-chain verification. `0 SHU` held; `$0` prior funding.
