# Shutter DAO 0x36 Impact Pilot — Round 2 Submission Pack (`ShutterPulse`)

- **Workstream:** Workstream 2 — Shutter API Conversion & Production Readiness
- **Applicant:** Quiet Ledger (`janitestkr-collab`)
- **Requested Grant:** `$2,000 USD` (`USDC + SHU` per DAO terms; matches `Crezno` R2 `$2,000` benchmark & fits cleanly inside the `$7,000–$14,000` unspent pool alongside `Crezno` & `readykeyper`)
- **Ethereum Mainnet Payout Address:** `0xb1b48f550a7E1Fbf618379f4C8eC4642bF953586`
- **Schedule:**
  1. **Dec 13–14, 2026:** Warm up Discourse account to **TL1** (15 min reading 30+ posts across 5+ topics) and post **Part 1 (Early WIP Feedback Thread)** inviting Brainbot / Exocortex / Jacob Czepluch / migrating-dApp operator feedback after 4–5 days of continuous Worker + automated Canary telemetry. **Do NOT bump/nag PR `#144`.**
  2. **Dec 20, 2026 (before Dec 21 23:59 UTC cutoff):** Fill `[LIVE 11-DAY TELEMETRY]` from `https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev/api/export/sla?format=json` and publish **Part 2 (Formal `[Round 2 Retroactive Grant]` Application)** — exact **Topic #1051 10-Section Schema**, strictly **`<= 560` narrative words** (under the 600-word SEEDGov limit).

---

## Part 1 — Early WIP Feedback Thread (Post ~Dec 13–14 after TL1)

**Title:** `ShutterPulse: Chiado Staging Shutter API Empirical Health Report, Pure-JS BLS12-381 Workbench & shutter-api#144 (Operator Feedback Welcome)`

Hi Shutter DAO, Brainbot, and Keyper operators,

While building an independent conversion and SLA monitoring suite (**ShutterPulse**, MIT) for developers migrating from **Chiado Staging → Gnosis Mainnet Shutter API** (e.g., teams following `Critter Crumbs`'s recent Mainnet API graduation), we encountered and documented several reproducible onboarding issues on the active **Staging Shutter API** set *(distinct from the Nov 25 retired Gnosis/Chiado encrypted-mempool keypers)*. Sharing our live empirical telemetry, conversion audit PDF, and upstream fix ahead of Round 2 for technical review:

1. **Live 24/7 Chiado SLA Canary, RPC Signer Runway & Reproducible CSV/JSON Dataset:** [`https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev`](https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev) — 15-minute Cloudflare Worker probes + automated GitHub Actions real BLS12-381 E2E canaries, public 14-day cumulative CSV/JSON SLA export (`/api/export/sla?format=csv`), and RPC-only Chiado (`0xd150...54ab`) + Mainnet (`0x228D...46bc`) signer xDAI runway complementing Jannik's merged `#137` without consuming Mainnet API quotas.
2. **Upstream Go Bugfix PR (Zero Overlap with `#143`/`#141`/`#137`):** [`shutter-network/shutter-api#144`](https://github.com/shutter-network/shutter-api/pull/144) — fixes `POST /api/event/compile_trigger_definition` emitting unparseable concatenated triple-JSON HTTP 400 errors (`internal/service/crypto.go` + `internal/middleware/error.go`), fixes `README.md` lines `177` & `187`, and adds Go regression tests (`go test`/`go vet`/`go build` passing).
3. **Pure-JS Edge/Browser BLS12-381 SDK (`@shutterpulse/crypto`) + Event-Trigger Studio + 6-Page Conversion Audit PDF:** [`janitestkr-collab/shutterpulse`](https://github.com/janitestkr-collab/shutterpulse) (`31.88 KB` gzipped pure JS passing **18/18** official `@shutter-network/shutter-sdk` vectors with zero WASM/Edge crash, interactive Event-Trigger preflight fixer, and [6-slide Conversion Audit PDF](https://github.com/janitestkr-collab/shutterpulse/blob/main/docs/ShutterPulse-Conversion-Audit.pdf)).

**Live Observation (`Dec 8–13`):** Our automated probes have recorded `[INSERT X 15m probes / Y E2E canaries / Z HTTP 502 incidents]` plus a live **Chiado Eon-16 key-release stall** where on-chain registrations confirm while `GET /api/time/get_decryption_key` returns `404` past unlock (and occasional `500` fallback refusals matching `#69`). All upstream logs are automatically scrubbed for private IPs before storage.

**Three focused questions for Brainbot / operators:**
1. Is the Chiado Staging Eon-16 key-release stall expected during ongoing staging maintenance, or should migrating teams wait on an upcoming staging eon rotation?
2. For teams moving from Chiado to Mainnet Shutter API, are there additional preflight checks (beyond Event-Trigger validation, signer xDAI runway, and BLS12-381 vector verification) that would cut Brainbot support triage?
3. Would exporting our sanitized SLA CSV/JSON schema in Prometheus/OpenMetrics format make it easier to cross-check alongside internal `#137` signer alerts?

Any candid critique on metrics, methodology, or PR `#144` is greatly appreciated.

---

## Part 2 — Formal Round 2 Application Template (Exact Topic #1051 10-Section Schema · Strictly <= 540 Narrative Words · Post Dec 20)

**Title:** `[Round 2 Retroactive Grant] — ShutterPulse: Live BLS12-381 Shutter API SLA Canary, Pure-JS Conversion Workbench & Upstream PR #144`

### 1. Title
ShutterPulse — Live BLS12-381 Shutter API SLA Canary, Pure-JS Edge Conversion Workbench & Upstream Go PR `#144`

### 2. Applicant
Quiet Ledger (`janitestkr-collab`, independent solo engineer)

### 3. Workstream
**Workstream 2 — Shutter API Conversion** (Zero overlap with `ShutterMCP#1` or `shutter-api#143`/`#141`/`#137`; complements `#137` signer metrics for migrating teams such as `Critter Crumbs`-class deployments).

### 4. Problem and Scope
Teams moving from Chiado Staging to Gnosis Mainnet Shutter API face three blockers: no public real-crypto SLA dataset, `compile_trigger_definition` emitting unparseable concatenated multi-JSON HTTP `400` responses plus broken README triggers (`B2`/`B3`), and a `1.1 MB` WASM SDK crashing Edge/Workers (`B5`). ShutterPulse fixes these with completed MIT deliverables running at `$0/month`.

### 5. Completed Deliverables
1. **Upstream Go PR `shutter-network/shutter-api#144`:** Fixed missing `return` + double-write in `CompileEventTriggerDefinition` (`crypto.go`) and multi-body concatenation (`error.go`), corrected `README.md:177,187`, and added regression tests (`go test`/`vet`/`build` passing; zero conflict with `#143`/`#141`/`#137`).
2. **24/7 SLA Canary & RPC Signer Monitor (`Dec 8–20`):** Cloudflare Worker (`15m` probes, `<2ms` CPU) + automated GitHub Actions BLS12-381 Chiado canaries logging **`[INSERT: X 15m probes, Y E2E canaries, Z% Chiado uptime, N 502s]`**, RPC-only Chiado (`0xd150...54ab`) & Mainnet (`0x228D...46bc`) signer xDAI runway (zero Mainnet API quota burn), tri-state `5xx` inconclusive detection, private-IP scrubbing, and public **14-day CSV/JSON SLA export** (`/api/export/sla?format=csv`).
3. **Pure-JS `@shutterpulse/crypto` (`31.88 KB` gz) & Event-Trigger Studio:** Passes **18/18** official SDK vectors byte-for-byte with zero WASM, verified live on Chiado (`tx 0x33073c89...`), plus an interactive Event-Trigger preflight auto-fixer (`B2`/`B3`).
4. **Conversion Audit PDF & Architecture SVG:** 6-slide technical audit (`docs/ShutterPulse-Conversion-Audit.pdf`) and verified architecture diagram (`docs/architecture.svg`).

### 6. Evidence Links and Verification
- **Live App & CSV Export:** `https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev` · `https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev/api/export/sla?format=csv`
- **Public MIT Repo:** `https://github.com/janitestkr-collab/shutterpulse`
- **Upstream Go PR:** `https://github.com/shutter-network/shutter-api/pull/144`
- **Audit PDF & SVG:** `https://github.com/janitestkr-collab/shutterpulse/blob/main/docs/ShutterPulse-Conversion-Audit.pdf` · `https://github.com/janitestkr-collab/shutterpulse/blob/main/docs/architecture.svg`
- **Canary Runs:** `https://github.com/janitestkr-collab/shutterpulse/actions/workflows/canary.yml`
- **Chiado TXs:** Interop `0x33073c89101e33f2cb6e807e4a5bf3800c6e406a03758f8aa515d8f53a2e8eb7` · Canary #1 `0xf1608efb8079d0ff9b7fcc9c8b8c4539def0ca16a155befa257055ad78cf50bc`

### 7. Result and Next Decisions Enabled
1. **Brainbot maintainers:** Merge PR `#144` to stop multi-JSON `400` crashes and inspect the sanitized Chiado Eon-16 stall / `502` CSV (`#69`, active Staging API keypers, distinct from Nov 25 retired encrypted-mempool keypers).
2. **Migrating dApps:** Preflight Event-Triggers and deploy pure-JS BLS12-381 on Edge/Workers without WASM hacks.
3. **DAO delegates:** Independently verify Staging health and Mainnet signer runway without spending API quotas.

### 8. Honest Limitations
- PR `#144` awaits maintainer review; Docker integration tests were not run locally (all Go unit/vet/build and JS/Worker tests passed).
- Automated E2E canaries target Chiado only; Mainnet monitoring is strictly RPC-only.
- Chiado key-release recovery depends on Staging operators.

### 9. Requested Award and Rationale
**`$2,000 USD`** (`USDC + SHU`, aligned with Round 2 peer `Crezno` `$2,000` and R1 `RaidGuild` `$1,800`):
- Upstream Go PR `#144` & regression suite: `$450`
- 24/7 SLA Canary, RPC signer runway & 14-day CSV/JSON dataset: `$600`
- Pure-JS `@shutterpulse/crypto` (`18/18` vectors) & Event-Trigger Studio: `$600`
- 6-slide Conversion Audit PDF, SVG & Readiness Ledger: `$350`

### 10. Authorship, AI Disclosure, COI & Payout Address
- **Authorship & AI:** Quiet Ledger (`janitestkr-collab`). AI tools assisted scaffolding/drafting under human review; every vector, Go/JS test, Chiado TX, and E2E check was independently executed.
- **COI:** `0 SHU` held; `$0` prior Shutter DAO/Brainbot funding.
- **Ethereum Mainnet Payout (EOA):** `0xb1b48f550a7E1Fbf618379f4C8eC4642bF953586`
