# Shutter DAO 0x36 Impact Pilot — Round 2 Submission Pack (`ShutterPulse`)

- **Workstream:** Workstream 2 — Shutter API Conversion & Production Readiness
- **Applicant:** Quiet Ledger (`janitestkr-collab`)
- **Requested Grant:** `$2,000 USD` (`USDC + SHU` per DAO terms; matches `Crezno` R2 `$2,000` benchmark inside the `$7,000–$14,000` unspent pool)
- **Ethereum Mainnet Payout Address (EOA):** `0xb1b48f550a7E1Fbf618379f4C8eC4642bF953586`
- **Schedule:**
  1. **Dec 13–14, 2026:** Warm up Discourse account to **TL1** (15 min reading 30+ posts across 5+ topics) and post **Part 1 (Early WIP Feedback Thread)** inviting Brainbot / Exocortex / Jacob Czepluch / operator review after 4–5 days of live Worker + automated hourly Canary telemetry. **Do NOT bump/nag PR `#144`.**
  2. **Dec 20, 2026 (before Dec 21 23:59 UTC cutoff):** Fill `[LIVE 11-DAY TELEMETRY]` from `https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev/api/export/sla?format=json` and publish **Part 2** (exact **Topic #1051 10-Section Schema**, strictly `<= 550` raw words).

---

## Part 1 — Early WIP Feedback Thread (Post ~Dec 13–14 after TL1)

**Title:** `ShutterPulse: Chiado Staging Shutter API Empirical Health Report, Pure-JS BLS12-381 Workbench & shutter-api#144 (Operator Feedback Welcome)`

Hi Shutter DAO, Brainbot, and Keyper operators,

While building an independent conversion and SLA monitoring suite (**ShutterPulse**, MIT) for developers migrating from **Chiado Staging → Gnosis Mainnet Shutter API** (e.g., teams following `Critter Crumbs`'s recent Mainnet API graduation), we documented reproducible onboarding blockers on the active **Staging Shutter API** set *(distinct from the Nov 25 retired Gnosis/Chiado encrypted-mempool keypers)*. Sharing our live empirical telemetry, conversion audit PDF, and upstream fix ahead of Round 2 for technical review:

1. **Live 24/7 Chiado SLA Canary, RPC Signer Runway & Reproducible CSV/JSON Dataset:** [`https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev`](https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev) — 15-minute Cloudflare Worker probes + hourly GitHub Actions real BLS12-381 E2E canaries, 14-day cumulative CSV/JSON SLA export (`/api/export/sla?format=csv`), and RPC-only Chiado (`0xd150...54ab`) + Mainnet (`0x228D...46bc`) signer xDAI runway complementing Jannik's merged `#137` without consuming Mainnet API quotas.
2. **Upstream Go Bugfix PR (Zero Overlap with `#143`/`#141`/`#137`):** [`shutter-network/shutter-api#144`](https://github.com/shutter-network/shutter-api/pull/144) — fixes `POST /api/event/compile_trigger_definition` emitting unparseable concatenated triple-JSON HTTP 400 errors (`internal/service/crypto.go` + `internal/middleware/error.go`), fixes `README.md` lines `177` & `187`, and adds Go regression tests (`go test`/`go vet`/`go build` passing).
3. **Pure-JS Edge/Browser BLS12-381 SDK (`@shutterpulse/crypto`) + Event-Trigger Studio + 6-Slide Conversion Audit PDF:** [`janitestkr-collab/shutterpulse`](https://github.com/janitestkr-collab/shutterpulse) (`31.88 KB` gzipped pure JS passing **18/18** official `@shutter-network/shutter-sdk` vectors with zero WASM/Edge crash, interactive Event-Trigger preflight auto-fixer, and [6-slide Conversion Audit PDF](https://github.com/janitestkr-collab/shutterpulse/releases/download/v1.2.0/ShutterPulse-Conversion-Audit.pdf)).

**Live Observation (`Dec 8–13`):** Our automated probes recorded `[INSERT X 15m probes / Y E2E canaries / Z HTTP 502 incidents]` plus a live **Chiado Eon-16 key-release stall** where on-chain registrations confirm while `GET /api/time/get_decryption_key` returns `404` past unlock (with occasional `500` fallback refusals matching `#69`). All upstream logs are automatically scrubbed for private IPs before persistence.

**Three focused questions for Brainbot / operators:**
1. Is the Chiado Staging Eon-16 key-release stall expected during ongoing staging maintenance, or should migrating teams wait on a staging eon rotation?
2. For teams moving from Chiado to Mainnet Shutter API, are there additional preflight checks (beyond Event-Trigger validation, signer xDAI runway, and BLS12-381 vector verification) that would cut support triage?
3. Would exporting our sanitized SLA CSV/JSON schema in OpenMetrics/Prometheus format help cross-check alongside internal `#137` signer alerts?

Any candid critique on metrics, methodology, or PR `#144` is greatly appreciated.

---

## Part 2 — Formal Round 2 Application (Exact Topic #1051 10-Section Schema · Post Dec 20)

### 1. Title
`[Round 2 Retroactive Grant] — Quiet Ledger / ShutterPulse (Live BLS12-381 Shutter API SLA Canary, Pure-JS Conversion Workbench & PR #144)`

### 2. Requested award
**`$2,000 USD`** (`USDC + SHU` per DAO terms) to Ethereum Mainnet EOA `0xb1b48f550a7E1Fbf618379f4C8eC4642bF953586`.

### 3. Summary
**ShutterPulse** is a completed, MIT-licensed telemetry, pure-JS cryptography, and upstream bugfix suite built for teams moving from Chiado Staging to Gnosis Mainnet Shutter API at `$0/month` operating cost. It fixes unparseable concatenated multi-JSON HTTP `400` responses and broken README triggers upstream (`shutter-api#144`), provides continuous 15-minute SLA probing plus real BLS12-381 E2E canaries with public 14-day CSV/JSON export, tracks Chiado/Mainnet signer xDAI runway strictly via public RPC, and ships a `31.88 KB` pure-JS BLS12-381 engine passing 18/18 official SDK vectors without WASM Edge crashes.

### 4. Contribution and authorship
Built and verified independently by **Quiet Ledger (`janitestkr-collab`)**. Core engineering, upstream Go PR `#144`, live Cloudflare Worker deployment (`v1.2.0`), 6-slide Conversion Audit PDF, and `46/46` tests were completed **`2026-12-09`**, with continuous automated telemetry accumulating through **`2026-12-20`**. AI coding assistants assisted with scaffolding, tests, and drafting under direct human supervision; every Go/JS test, 18/18 vector match, Chiado transaction, and browser E2E check was independently executed and verified.

### 5. Workstream connection
**Workstream 2 — Shutter API Conversion.** Moves concrete developer-conversion bottlenecks forward for migrating API dApps (`Critter Crumbs`-class deployments): eliminates `compile_trigger_definition` parser crashes (`B2`/`B3`), replaces the `1.1 MB` Edge-incompatible WASM SDK (`B5`), complements Brainbot's merged `#137` signer metric via external RPC-only runway checks, and supplies the first public reproducible Chiado Staging SLA dataset (`B1`). Zero overlap with `ShutterMCP#1` or `shutter-api#143`/`#141`/`#137`.

### 6. Evidence
- **Live App & Reproducible SLA Export:** `https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev` · `https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev/api/export/sla?format=csv` · `/api/export/sla?format=json`
- **Public MIT Repo (`46/46` tests, `16.31 KB` Worker):** `https://github.com/janitestkr-collab/shutterpulse`
- **Upstream Go PR (`go test`/`vet`/`build` PASS):** `https://github.com/shutter-network/shutter-api/pull/144`
- **6-Slide Conversion Audit PDF & Architecture SVG:** `https://github.com/janitestkr-collab/shutterpulse/releases/download/v1.2.0/ShutterPulse-Conversion-Audit.pdf` · `https://github.com/janitestkr-collab/shutterpulse/blob/main/docs/architecture.svg`
- **Automated BLS12-381 Canaries (`Dec 8–20`):** `https://github.com/janitestkr-collab/shutterpulse/actions/workflows/canary.yml` — `[INSERT: X 15m probes, Y E2E canaries, Z% Chiado uptime, N 502s]`
- **Chiado On-Chain TXs:** Interop `0x33073c89101e33f2cb6e807e4a5bf3800c6e406a03758f8aa515d8f53a2e8eb7` · Canary #1 `0xf1608efb8079d0ff9b7fcc9c8b8c4539def0ca16a155befa257055ad78cf50bc` · Canary #2 `0xcb061ceeadfa514925d497bfc2231fc7321bda9d2b009ab1de8a57e8f1dbec80`

### 7. Result and next decision
1. **Brainbot maintainers:** Merge PR `#144` to stop multi-JSON `400` errors and inspect our sanitized Chiado Eon-16 stall / `502` CSV (`#69`, active Staging API keypers, distinct from Nov 25 retired encrypted-mempool keypers).
2. **Migrating dApps:** Preflight Event-Triggers and deploy pure-JS BLS12-381 (`31.88 KB` gz) in Edge/Workers without WASM hacks.
3. **DAO delegates:** Audit Staging SLA and Mainnet signer xDAI runway without spending API quotas.
**Honest limitations:** PR `#144` awaits maintainer review; Docker integration tests were not run locally (all Go unit/vet/build and `46/46` JS/Worker tests passed); Mainnet monitoring is strictly RPC-only; Chiado recovery depends on Staging operators.

### 8. Compensation and conflict disclosure
`0 SHU` held. `$0` prior, current, or expected grant, client payment, employment, or commercial relationship with Shutter DAO 0x36 or Brainbot. **No part of this work has been compensated elsewhere.**

### 9. Requested award rationale
**`$2,000 USD`** benchmarked to Round 2 peers (`Crezno` `$2,000`, R1 `RaidGuild` `$1,800`):
- Upstream Go PR `#144` & regression tests (`B2`/`B3`): `$450`
- 24/7 SLA Canary, RPC signer runway & 14-day CSV/JSON dataset: `$600`
- Pure-JS `@shutterpulse/crypto` (`18/18` vectors) & Event-Trigger Studio: `$600`
- 6-slide Conversion Audit PDF, SVG & Readiness Ledger: `$350`

### 10. Contact and payment details
- **Forum handle:** `@quiet-ledger` *(confirm exact Discourse username upon posting)*
- **Contact:** GitHub `https://github.com/janitestkr-collab` · Email `needpairteam@gmail.com`
- **Ethereum Mainnet Payment Address (EOA):** `0xb1b48f550a7E1Fbf618379f4C8eC4642bF953586`
