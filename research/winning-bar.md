# ShutterPulse — Honest Winning-Bar Analysis & Pre-Dec 13 Upgrade Blueprint

- **Prepared:** `2026-12-09 15:08 KST` (`06:08 UTC`) by Worker 1 (Research · Winning Bar · Strategy)
- **Target Gate:** Pass **SEEDGov Completeness Check** + Win **`Exocortex GmbH` (`13.22M SHU`) + `Jacob Czepluch` (`8.33M SHU`)** (`94.7%` of active non-admin R1 VP) on the `2027-01-08` Snapshot vote.
- **Pool Reality:** `$7,000` nominal R2 pool (up to `$14,000` total unspent). With only **1 formal R2 app (`Crezno`, `$2,000`)** and **1 strong WIP (`readykeyper`, est. `$2,000–$2,500`)** visible as of Dec 9, an elite **Workstream 2 (Shutter API Conversion)** submission at **`$2,000–$2,200`** faces **zero direct workstream crowding** and fits comfortably inside the `$7,000` pool WITHOUT even needing to displace `Crezno` or `readykeyper`!

---

## 1. Honest Competitive Scoring Matrix (Out of 100)

Scored rigorously against **SEEDGov Pass/Fail Gate (Topic #1051)** + **Exocortex/Brainbot & Jacob Czepluch Approval Criteria**:

| Dimension (Weight) | `Crezno` (Topic #1078, `$2,000`) | `readykeyper` (Topic #1059, WIP) | `tidelit4` (`shutter-api#143`, PR only) | `ShutterPulse` **Current v1.0** (Dec 9) | `ShutterPulse` **Target v1.2** (Post-Upgrades, Dec 13→20) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **1. SEEDGov 10-Section & `<=600`-Word Gate** *(Pass/Fail + 15 pts)* | **15 / 15** *(Exact 10-section schema, crisp narrative, itemized `$2K`)* | **11 / 15** *(WIP only; formal app pending)* | **0 / 15** *(No forum post/app)* | **9 / 15** *(Draft merges sections into 5 headings; missing Sec 9 itemized rationale & explicit Sec 7 next-decision matrix)* | **15 / 15** *(Exact Topic #1051 10-section template, `~540` narrative words, itemized `$2,200` rationale)* |
| **2. Active Workstream Directness** *(15 pts)* | **11 / 15** *(PEN is outside core 4 workstreams; leans on exceptional clause + DAO treasury link)* | **15 / 15** *(Workstream 1: Private Voting Keypers — matches Brainbot Dec grant goal verbatim)* | **8 / 15** *(Workstream 2 minor docs patch)* | **15 / 15** *(Workstream 2: Shutter API Conversion — sole R2 contender; ties directly to Critter Crumbs Mainnet migration & `#137`/`#69`)* | **15 / 15** *(Plus explicit tie-in to `Critter Crumbs`, `#137`, `#69`, and non-duplication with Brainbot's Dec grant)* |
| **3. Live Reproducible Evidence & Dataset Rigor** *(25 pts)* | **23 / 25** *(Verified mainnet Etherscan + 83/83 live checks + PR #6/#7 + fork-tested runbook)* | **24 / 25** *(M1–M3 PRs, 113 tests, 3 demo videos, reproducible local 3-keyper harness; local-only so far)* | **5 / 25** *(6-line README diff, no live verification record)* | **16 / 25** *(Live URL + PR `#144` + 58 Worker probes, **MINUS -9 pts** for broken Canary cron (`2` runs only), false-green B2/B4 during 502, and 24h KV truncation)* | **24 / 25** *(11-day continuous Worker + automated Canary runs, tri-state B2/B4 fix, 14d rollup + public `CSV/JSON` export endpoint, 18/18 vectors, 90s video)* |
| **4. Exocortex (Brainbot) Value & Zero-Drag Fit** *(25 pts)* | **22 / 25** *(Directly answers post-Sept/oSnap DAO treasury security priority; zero core-code risk)* | **24 / 25** *(Already featured in Brainbot Nov Update; zero suite code changes; AGPL-3.0 reusable)* | **6 / 25** *(Minor README polish; tiny impact)* | **19 / 25** *(Strong PR `#144` + real Chiado stall/502 catch + RPC signer runway complementing `#137`, held back by canary cron gap & 502 false-green)* | **23 / 25** *(Clean Go PR `#144` + actionable Chiado Eon-16/502 CSV dataset + pure-JS 31.88 KB edge SDK + Executive Conversion Audit PDF)* |
| **5. Jacob Czepluch Operator Empathy & Ask Discipline** *(20 pts)* | **18 / 20** *(Pragmatic one-command tool, disciplined `$2,000` ask, honest limitations)* | **19 / 20** *(Built directly for Keyper operators like Jacob! Honest failure-path focus)* | **4 / 20** *(No operator workflow)* | **16 / 20** *(Honest Chiado stall reporting + zero-cost architecture, needs itemized rationale & clearer operator decision memo)* | **19 / 20** *(Operator-ready Go/Fix Audit PDF + downloadable SLA evidence + transparent limitations + itemized `$2,200` or `$2,000` ask)* |
| **TOTAL SCORE** | **89 / 100** *(Strong YES)* | **93 / 100** *(Strongest WIP)* | **23 / 100** *(Non-contender)* | **75 / 100** *(Vulnerable to Exocortex scrutiny on Canary/502 defects)* | **96 / 100** *(Clear Whale YES + Top-2 R2 Standard)* |

### Brutally Honest Diagnosis of Current v1.0 (`75/100`)
ShutterPulse's **core technical foundation is already R2-winner caliber** (real Go upstream bugfix PR `#144`, pure-JS `31.88 KB` BLS12-381 matching 18/18 official SDK vectors, live deployed Cloudflare Worker catching real Chiado HTTP 502 outages and Eon-16 stalls at `$0/mo`). **HOWEVER, three live credibility leaks would cost us Exocortex's `13.22M SHU` vote if left unpatched before Dec 13:**
1. **`canary.yml` cron (`13,43 * * * *`) has NOT fired once in 4.5+ hours** (`2` manual runs only — delegates clicking the Actions tab will immediately notice!).
2. **False-green `Resolved on Live API` badge on B2 & B4 during Chiado HTTP 502 blips** (one click during a 502 would make Brainbot engineers distrust our telemetry!).
3. **24-hour KV ring buffer truncation + missing CSV/JSON dataset export + non-compliant 5-heading draft** (missing Topic #1051's exact 10 sections and itemized USD rationale).

Fixing those defects + adding high-leverage conversion artifacts lifts ShutterPulse from **`75/100` → `96/100`**.

---

## 2. Exact Top 3 High-Leverage Upgrades for W2 / W3 / W4 (Before Dec 13 WIP Post)

### UPGRADE #1 — W2 (Core Engine & Telemetry Integrity) **[P0 — MUST LAND FIRST]**
1. **Guarantee Automated E2E BLS12-381 Canary Execution (Fix `canary_runs_24h = 2`):**
   - Investigate why GitHub Actions `schedule: 13,43 * * * *` failed to trigger across 9 consecutive slots (`01:43`–`05:43 UTC`).
   - **Recommended Resilient Fix (`$0/mo`):** Keep GitHub Actions `schedule` (relax to `17 * * * *` hourly if GitHub throttles `<1h` crons on new accounts) **AND** optionally wire Cloudflare Worker's proven 100%-reliable `scheduled()` cron (firing every 15m without a single drop!) to dispatch `canary.yml` via `workflow_dispatch` every 30 or 60 minutes (guarded by a fine-grained PAT secret `GH_CANARY_DISPATCH_TOKEN` with `actions:write` only, or verify automated GitHub schedule firing cleanly within 2 hours). Target: **`>= 100–250` genuine automated E2E canary runs by Dec 20**.
2. **Fix Tri-State `B2` / `B4` Probe Logic (Eliminate False-Green During HTTP 502):**
   - In `packages/shared` + `apps/worker/src/probes.ts` + `kv-store.ts` + `ReadinessLedgerTab.tsx`:
     - Change `malformed_400_bug_present` and `docs_slash_404_present` from `boolean` to `boolean | null`.
     - `B2`: `true` if `status === 400 && is_malformed_multi_json`; `false` ONLY if `status === 400 && !is_malformed_multi_json`; **`null` (inconclusive)** if `status !== 400` (e.g., `502`, `500`, `0`).
     - `B4`: `true` if `status === 404`; `false` ONLY if `status >= 200 && status < 400`; **`null` (inconclusive)** if `status >= 500 || status === 0`.
     - UI renders neutral `Inconclusive (HTTP 502)` badge when `live_detected === null` — NEVER green `Resolved on Live API`!
   - Add unit tests in `apps/worker/test/worker.test.mjs` explicitly asserting HTTP 502 → `null` inconclusive for B2 & B4!
3. **14-Day Cumulative Daily Rollup + Empirical SLA Export Endpoint (`GET /api/export/sla?format=csv|json`):**
   - Add a lightweight KV key `sla:daily:14d` (max 14 daily buckets: date, probe_total, probe_ok, outage_5xx_count, b2_detected_count, canary_total, canary_pass, canary_key_stall_count, p50/p95 register latency, min/max Chiado & Mainnet signer xDAI) so multi-day totals **survive the 24h ring buffer** without exceeding free-tier KV writes (`+1` write per probe/canary keeps daily writes `< 410 / 1,000`, still `>59%` free-tier headroom!).
   - Expose **`GET /api/export/sla?format=json`** and **`GET /api/export/sla?format=csv`** (`Content-Disposition: attachment; filename="shutterpulse-sla-export.csv"`) plus one-click **Download SLA CSV / JSON** buttons in `LiveSlaPulseTab` & `ReadinessLedgerTab`.
   - Include `sla_cumulative` summary in `/api/overview` so Dec 13 WIP & Dec 20 formal applications cite **100% live-reproducible multi-day counts**.

---

### UPGRADE #2 — W3 (Executive Conversion Pack, Visual Proof & Exact Template Alignment) **[P0]**
1. **Crisp Architecture Visual (`docs/architecture.svg`) + 2-Page Executive Shutter API Conversion Audit PDF (`docs/ShutterPulse_Conversion_Audit.pdf`):**
   - **Page 1 (Executive Conversion Pitch — built for Exocortex & Jacob in 60 seconds):** Problem (`B1–B5` Chiado→Mainnet conversion blockers), Architecture diagram (`Browser Pure-JS 31.88 KB` ↔ `Cloudflare Worker <2ms CPU` ↔ `E2E BLS12-381 Canary` ↔ `Upstream PR #144`), Live Empirical Highlights (Chiado 502 outages + Eon-16 stall + RPC-only signer runway complementing Jannik's merged `#137`), and **Concrete Decisions Enabled** for Brainbot, migrating teams (e.g., `Critter Crumbs` class), and DAO delegates.
   - **Page 2 (Technical Verification Appendix):** Full `B1–B5` defect & reproduction matrix, `@shutterpulse/crypto` (`31.88 KB` gzipped, `18/18` official SDK vectors, Edge-native) vs `@shutter-network/shutter-sdk` (`1.1 MB` unpacked WASM, crashes Workers) benchmark table, PR `#144` zero-collision audit (`#143`/`#141`/`#137`), security/privacy guarantees (RFC1918 IP scrubbing, zero Mainnet API quota burn, `$0/mo` cost).
2. **90-Second Live Proof Demo Video (`docs/demo/shutterpulse-demo-90s.mp4` + linkable GitHub release/host):**
   - Modeled directly on `readykeyper`'s winning video cadence (Topic #1059 M1/M2/M3):
     - `0:00–0:25`: Live SLA Pulse hero (`shutterpulse.quiet-ledger-27a12e8884b5.workers.dev`), real Chiado Eon-16 key-release stall + resolved 502 outage incidents, RPC-only Chiado/Mainnet signer runway, one-click **Export SLA CSV**.
     - `0:25–0:55`: Event-Trigger Studio catching README `B3` syntax/integer bugs, auto-fixing deterministically, compiling live against Chiado (`HTTP 200` hex `trigger_definition`), AND safely parsing live `B2` concatenated multi-JSON `HTTP 400`.
     - `0:55–1:15`: Pure-JS BLS12-381 Workbench encrypting & verifying 18/18 official SDK vectors locally in-browser (`0` WASM, `<35ms`).
     - `1:15–1:30`: Upstream Go PR `shutter-network/shutter-api#144` diff + `go test ./...` PASS + `$0/mo` architecture summary.
3. **Rewrite `docs/SHUTTER_R2_SUBMISSION_DRAFT.md` Part 2 to Exact Topic #1051 10-Section Schema:**
   - Strictly preserve numbered Sections **`1` through `10`** verbatim from Topic #1051.
   - Keep narrative strictly **`510–560` words** (verified with an automated word-count script excluding ONLY Title, Evidence links/hashes, payment address, and compact COI/comp disclosures).
   - **Add Section 9 Itemized Requested Award Rationale (`$2,200 USD` — or consider `$2,000 USD` parity with `Crezno`):**
     - Example clean 4-part breakdown (`$2,200`):
       - **A. Upstream Go PR `#144` + Regression Tests (`B2`/`B3`):** `$500`
       - **B. 24/7 Live SLA Canary, RPC Signer Runway & Reproducible CSV/JSON Telemetry (`Dec 9–20`):** `$650`
       - **C. Pure-JS `@shutterpulse/crypto` (`18/18` SDK Vectors, Edge-Ready) & Event-Trigger Preflight Studio:** `$650`
       - **D. Production Readiness Ledger, Conversion Audit PDF & Live Demo Kit:** `$400`
       - *(Note: `$2,000` (`$450 / $600 / $600 / $350`) is also a smart psychological anchor matching `Crezno`'s exact `$2,000` ask and close to `RaidGuild`'s Jacob-approved `$1,800` — both `$2,000` and `$2,200` sit squarely in the whale comfort zone!)*
   - **Strengthen Section 7 (`Result and next decision`)** with 3 named decision-makers:
     1. **Brainbot / `shutter-api` maintainers:** Merge PR `#144` to eliminate multi-JSON HTTP 400s & broken README examples, and inspect the exported Chiado Eon-16 stall / 502 incident CSV to diagnose Staging keyper delivery (`#69`).
     2. **Migrating Shutter API dApps (e.g., sealed-bid/allocation teams moving Chiado → Mainnet):** Use Event-Trigger Studio + `@shutterpulse/crypto` to validate triggers pre-flight and run BLS12-381 in Edge/Workers without WASM hosting hacks.
     3. **Shutter DAO 0x36 delegates:** Independently verify Shutter API Staging health and Mainnet signer xDAI runway without spending Mainnet API quotas or trusting self-reported metrics.

---

### UPGRADE #3 — W4 (Red-Team G3 Audit, Subtle Upstream Follow-Up & Dec 13→20 Execution Discipline) **[P1]**
1. **Independent Read-Only Red-Team G3 Audit (Before Dec 13 WIP Post & Again Before Dec 20 Final Post):**
   - **SEEDGov Completeness Check:** Verify all 10 Topic #1051 fields, exact narrative word count `<=600`, EOA payout address (`0xb1b48f550a7E1Fbf618379f4C8eC4642bF953586`), zero-SHU & AI-tool disclosures, and honest limitations (explicitly noting: PR `#144` awaits maintainer review; Docker integration tests not run locally; Mainnet monitoring is RPC-only; Chiado recovery depends on Staging operators; **never conflate retired Nov 25 Gnosis/Chiado encrypted-mempool keypers with Staging API keypers**).
   - **3-Tier E2E QA on Live Deployment (`shutterpulse.quiet-ledger-27a12e8884b5.workers.dev`):**
     - Tier 1 (Macro): Full 4-tab flow + live `/api/overview`, `/api/incidents`, `/api/history`, `/api/export/sla?format=csv` & `json`, verified automated Canary cadence (`>= 6+` scheduled runs before Dec 13!).
     - Tier 2 (Mid): Simulated HTTP 502 response verifying B2/B4 render `Inconclusive`, Event-Trigger Studio live Chiado compile + B2 multi-JSON error recovery, BLS12-381 18/18 vector test pass.
     - Tier 3 (Micro): Zero private IPv4/RFC1918/`dial tcp` leakage in all KV logs & CSV exports, CSP/security headers intact, mobile layout & accessibility pass, `$0` recurring cost & KV write ceiling verified (`< 450 / 1,000` writes/day).
2. **Subtle, High-Signal Upstream & Forum Follow-Up (Zero Nagging!):**
   - **Do NOT bump/nag PR `#144`** (remember `#141` has waited 18 days and `#143` 7 days — nagging hurts credibility with Brainbot).
   - **Dec 13–14 WIP Forum Post (after TL1 warm-up):** Frame as an actionable **Chiado Staging Empirical Health & Conversion Report** (mirroring `readykeyper`'s low-ego operator tone), attaching: (a) 4–5 days of live Worker + automated Canary telemetry + downloadable CSV link, (b) live evidence of the Chiado Eon-16 key-release stall & recurring 502 blips (explicitly clarifying this is the active Staging API set, distinct from the Nov 25 retired encrypted-mempool set), (c) link to PR `#144` & `#137`-complementary RPC signer runway, and (d) 90s demo video + 2-page Conversion Audit PDF. Ask 3 focused operator questions (matching `readykeyper`'s style) to invite authentic Brainbot/Jacob dialogue before Dec 20.
   - **Optional Single Surgical Comment on `shutter-api#69` (Only If Chiado Still Stalls on Dec 13):** One concise 5-line comment linking sanitized Eon-16 reproduction & live canary CSV — strictly value-add, zero grant promotion inside GitHub issues.
