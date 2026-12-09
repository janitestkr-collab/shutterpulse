# ShutterPulse — Live Ecosystem Audit, Competitive Intelligence & Whale Voting Reference

- **Live Audit Timestamp:** `2026-12-09 15:05–15:08 KST` (`2026-12-09 06:05–06:08 UTC`)
- **Audit Scope:** Read-only live checks of `shutter-network/shutter-api` PRs (`#144`, `#143`, `#141`, `#137`, `#69`), `shutternetwork.discourse.group/latest.json`, Snapshot `shutterdao0x36.eth` voting records, deployed ShutterPulse Worker endpoints, and `janitestkr-collab/shutterpulse` GitHub Actions (`canary.yml`). Cost: `₩0`.

---

## 1. Live `shutter-network/shutter-api` Upstream PR & Issue Audit

| PR / Issue | Author | Status (2026-12-09 06:08 UTC) | Scope & Diff Summary | Comments / Reviews / Labels / CI | Overlap with `#144` | Strategic Significance |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **[PR #144](https://github.com/shutter-network/shutter-api/pull/144)** *(Ours)* | `janitestkr-collab` (Quiet Ledger) | **OPEN** (`merged=false`, `mergeable_state=clean`, opened `2026-12-08T16:37:42Z`) | `5` files (`+227 / -12`): fixes missing `return` + double-write in `internal/service/crypto.go`, multi-body loop in `internal/middleware/error.go`, broken `README.md` lines `177` & `187`, adds Go unit regression tests (`error_test.go`, `crypto_test.go`). | `0` comments, `0` reviews, `0` labels, `0` check-runs (first-time contributor fork PR awaits maintainer CI approval). | — | Clean, surgical Go + docs fix addressing real live HTTP 400 multi-JSON corruption (`B2`) and broken cURL docs (`B3`). Zero merge conflicts. |
| **[PR #143](https://github.com/shutter-network/shutter-api/pull/143)** | `tidelit4` | **OPEN** (`merged=false`, `mergeable_state=clean`, opened `2026-12-02T20:28:27Z`) | `1` file (`+2 / -4`): `README.md` lines `234–238` (stale note), `257` (`identity` query param), `386` (`encryptData` arg order). Commit includes `Co-Authored-By: Claude Opus 5.5`. | `0` comments, `0` reviews, `0` labels, `0` check-runs. | **0 lines** (`#144` edits lines `177` & `187`; >45 lines apart) | Pure 6-line docs PR; no Discourse post, no live deployment, no Go code or tests. Not a serious R2 competitor on its own. |
| **[PR #141](https://github.com/shutter-network/shutter-api/pull/141)** | `steven3002` (`Stevenhert` / `DappsOverApps`) | **OPEN** (`merged=false`, opened `2026-11-21T17:12:09Z`) | `7` files (`647`-line patch): supports multiple fallback keypers in `KEYPER_HTTP_URL` (`common/config.go`, `internal/usecase/crypto.go`, `keyper_fallback*_test.go`, `tests/init_test.go`). | `0` comments, `0` reviews, `0` labels. | **0 files** | Built by the same engineer behind `readykeyper`! Addresses fallback keyper resilience (`Issue #69`). Confirms Brainbot review backlog on external `shutter-api` PRs is multi-week (`18+` days for `#141`, `7` days for `#143`) — so do **NOT** treat merge before Dec 21 as guaranteed! |
| **[PR #137](https://github.com/shutter-network/shutter-api/pull/137)** | `jannikluhn` (Brainbot core dev) | **MERGED** (Aug 2026, reviewed by `ylembachar`) | Adds Prometheus signer-balance metric & monotonic `_total` counter naming (`metrics/metrics.go`, `crypto.go`, `eventtrigger.go`, `watcher.go`). | Merged (`1` review). | **0 files** | **HUGE VALIDATION SIGNAL:** Brainbot core devs explicitly care about Shutter API signer xDAI balance exhaustion! ShutterPulse's public, RPC-only Chiado + Mainnet signer runway monitor directly complements `#137` externally (even during container 502 outages, with zero Mainnet API quota burn). |
| **[Issue #69](https://github.com/shutter-network/shutter-api/issues/69)** | Upstream | **OPEN** | *"Update error thrown to users when the fallback keyper is not available."* | Open | Directly reproduced live by our Chiado Canary (`HTTP 500` fallback refusals). | Anchors ShutterPulse's `B1` telemetry + private-IP error scrubbing to a tracked upstream issue. |

---

## 2. Live Discourse Forum Audit (`shutternetwork.discourse.group/latest.json`)

Checked `2026-12-09 06:03 UTC` (top 30 topics + targeted searches for `Round 2 Retroactive`, `Chiado`, `shutter-api`, `RaidGuild`, `tidelit4`, `steven3002`, `Critter Crumbs`):

1. **Formal Round 2 Applications Posted So Far: ONLY ONE (`Crezno`)!**
   - **[Topic #1078](https://shutternetwork.discourse.group/t/1078)** (`2026-11-30`): `[Round 2 Retroactive Grant] — Crezno: Making Shutter PEN's treasury checkable by anyone` (`$2,000 USD`, 1 post, 19 views). Workstream 1 / Exceptional clause.
   - **Zero Workstream 2 (Shutter API Conversion) applications have been filed yet!** Wide-open lane for ShutterPulse.
2. **Active WIP Round 2 Builders:**
   - **[Topic #1059](https://shutternetwork.discourse.group/t/1059)** (`Stevenhert` / `steven3002` — `readykeyper`): **Bumped `2026-12-08 12:35 UTC` (yesterday!)** with **Post #4 (M3: deep check inside keyper container, 113 tests + M3 Demo Video)**. Zero public forum replies on Topic #1059 itself, **BUT Brainbot explicitly shouted it out in [Topic #1083](https://shutternetwork.discourse.group/t/1083) (`Brainbot Update for November 2026`, Dec 4)** under *Private Voting → Community*! Explicitly declares intent to apply for Impact Pilot Round 2.
   - **`tidelit4`:** Zero Discourse posts found.
   - **`0xShikhar` (`Topic #1008`, Sealed Proposal Kit on Shutter API):** R1 applicant (`$2,500`, 0 votes in R1); no R2 post yet.
3. **Brainbot Replies on Chiado Outage / Keyper Status:**
   - **ZERO public Discourse replies or notices** regarding the live Chiado Staging Eon-16 key-release stall or intermittent HTTP `502` outages.
   - In **[Topic #1083](https://shutternetwork.discourse.group/t/1083) (`2026-12-04`)**, Brainbot reported:
     - Gnosis Chain & **Chiado encrypted-mempool** keyper sets were **decommissioned on `2026-11-25`** ([Topic #1049](https://shutternetwork.discourse.group/t/1049)). *(Critical accuracy note: NEVER confuse retired encrypted-mempool Chiado keypers with Staging API keypers!)*
     - **Staging API Keyper Set:** `10 online / 11 active (Threshold 5/11)`
     - **Production API Keyper Set:** `5 online / 5 active (Threshold 3/5)`
   - **Actionable Insight:** Because Brainbot's own Dec 4 update showed Staging API keypers `10/11` healthy, ShutterPulse's live detection of **Chiado Eon-16 key-release stalls + 3 HTTP 502 outages in 14.5h** provides genuine, non-duplicative operational intelligence!
4. **Live Named Shutter API Conversion Signal (`Critter Crumbs`):**
   - Topic #1083 (`Shutter API` section): *"Critter Crumbs — Provided a key for them to use the Shutter API on Gnosis Mainnet for their private budget allocation use case, after testing it on Chiado. They will follow up on their usage timeline."* (See R1 [Topic #981](https://shutternetwork.discourse.group/t/981)).
   - Proves **Chiado → Gnosis Mainnet Shutter API conversion** is actively happening right now — and migrating teams face the exact `B1–B5` friction ShutterPulse eliminates.
5. **Brainbot December 2026 Grant Context ([Topic #1082](https://shutternetwork.discourse.group/t/1082), `$107,000` / `95,535 sUSDS`, `6.22 FTEs`):**
   - Brainbot's funded core priorities focus on (a) Encrypted Mempool EIP-8491/LUCID specs, (b) Permanent Private Voting (`PPVV`) Snapshot integration & fee structure, and (c) Concorde shared-agent MVP (`Indie.Solutions`).
   - Brainbot only has `3.4` developers stretched across all three — leaving **public Shutter API conversion diagnostics, pure-JS edge SDK tooling, and independent external SLA monitoring** clearly **non-duplicative** of Brainbot's paid scope!
6. **Security Hygiene Signal ([Topic #1058](https://shutternetwork.discourse.group/t/1058), Nov 25–30):**
   - `IvanVanjaKablar` requested a private security disclosure channel for `shlib`/`shutter-sdk`; Brainbot (`AnthonyCaravello`) replied with `security@brainbot.com`. Confirms heightened ecosystem awareness around security & private-IP/secret hygiene.

---

## 3. Live ShutterPulse Deployment & Canary Operations Check

Checked `2026-12-09 06:02–06:08 UTC` against `https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev` and `https://github.com/janitestkr-collab/shutterpulse/actions`:

### A. Cloudflare Worker 15-Minute Probe Cron — **HEALTHY & CLOCKWORK**
- **Probe Count (last 14.5h):** **`58 / 58` probes recorded** (`2026-12-08T16:41:26Z` → `2026-12-09T06:00:17Z`), firing every 15 minutes with zero missed ticks.
- **24h Availability (`sla_24h.uptime_pct`):** **`94.83%`** (`55` operational, `3` HTTP `502` outages caught live!):
  1. `2026-12-08T22:45:18Z` → resolved `2026-12-08T23:00:17Z` (`HTTP 502`, 15m window)
  2. `2026-12-09T04:15:18Z` → resolved `2026-12-09T04:30:18Z` (`HTTP 502`, 15m window)
  3. `2026-12-09T06:00:17Z` → active on `06:00Z` probe (`HTTP 502` across all 5 endpoints); direct curl at `06:07:14Z` returned `HTTP 200` (`eon: 16`), confirming transient gateway instability that auto-resolves on the `06:15Z` probe.
- **RPC-Only Signer Runway (1 Gwei Floor Active, Zero Mainnet API Calls):**
  - **Chiado** (`0xd150bbf86C686de1a25820A94c2C2397e0bC54ab`): `3.726082 xDAI` (`~79,515` regs left, block `#24,382,455`, `102 ms` RPC) — `healthy`.
  - **Gnosis Mainnet** (`0x228DefCF37Da29475F0EE2B9E4dfAeDc3b0746bc`): `2.966885 xDAI` (`~63,313` regs left, block `#49,695,109`, `273 ms` RPC) — `healthy`.

### B. CRITICAL OPERATIONAL DEFECTS FOUND LIVE (FOR W2 IMMEDIATE ACTION)

| Severity | Live Defect Found | Concrete Evidence | Operational Impact |
| :-: | :--- | :--- | :--- |
| **P0** | **GitHub Actions `canary.yml` `:13,:43` cron IS NOT FIRING** | Only **2 runs** exist on GitHub (`48109208854` @ `2026-12-08T16:42:10Z` and `48206107784` @ `2026-12-09T01:35:24Z`), both triggered immediately after commits `438ef31` and `88604a1` (manual dispatch). **9 consecutive scheduled slots (`01:43`–`05:43 UTC`, 4.5+ hours) did NOT execute.** `sla_24h.canary_runs_24h = 2`. | If unfixed, our Dec 13 WIP & Dec 20 formal application cannot truthfully claim "continuous 30-min E2E BLS12-381 Canary" — delegates clicking `actions/workflows/canary.yml` will see stale runs! |
| **P1** | **False-Green `B2` & `B4` Status During HTTP 502 Outages** | In `/api/overview` at `06:00:17Z` (HTTP `502` on all 5 probes), `probes.ts:299,397` sets `malformed_400_bug_present: false` and `docs_slash_404_present: false`. `ReadinessLedgerTab.tsx:18-19` then renders **`Resolved on Live API` (GREEN)** for B2 & B4 even though the server is 502-down and PR `#144` is unmerged! | Severe credibility risk if Exocortex/Brainbot inspects the dashboard during a 502 blip and sees a false "Resolved" badge. Must become tri-state (`true` / `false` / `null` inconclusive). |
| **P1** | **24-Hour KV Ring Buffer Drops Multi-Day Telemetry** | `kv-store.ts:23-24` caps `pulse:history:24h` at `96` items (`24h`) and `canary:history:48` at `48` items (`24h`), with no cumulative daily rollup or CSV/JSON export endpoint. | On Dec 20, the live API would only prove the last 24h instead of verifiable 11-day totals + downloadable empirical dataset (Topic #1051 explicitly prizes a *"reproducible dataset"*). |

---

## 4. Whale Voting Map & Psychology (`shutterdao0x36.eth` Snapshot Data)

### Exact Round 1 Approval Voting Breakdown (`0x57d0...b4d8`, Nov 4–7, 2026 — `31,391,487 SHU` cast)

| Voter Identity | Address | Voting Power (SHU) | % of R1 Total | % of Non-Admin Active VP (`22.76M`) | R1 Vote | Blockful Retro Grant Vote (`0xb03c...`) |
| :--- | :--- | ---: | ---: | ---: | :--- | :--- |
| **Exocortex GmbH** *(Brainbot founders Heiko F, Luis, Loring)* | `0x0f853a4c...B417c0Ba` | **13,221,074** | **42.12%** | **58.08%** *(Solo Majority!)* | `[]` (**BLANK** — 0/16 approved) | **`$50K` YES** (Choice 3) |
| **Jacob Czepluch** *(ex-Brainbot 7 yrs, ProtoDAO, OG Keyper)* | `0x06c2c4dB...dCBa6Ae2` | **8,326,912** | **26.53%** | **36.58%** | **`[5]` RaidGuild ONLY** (`$1,800`) | *(did not vote)* |
| **Axia Network** *(Program Design Partner — COI)* | `0xE93D59CC...079E2b5` | **8,261,662** | **26.32%** | *Excluded (COI Abstain)* | `[]` (**BLANK** — COI abstention, Topic #875 Post #11) | `$0` (Choice 1) |
| Unknown Delegate (`0xf498...`) | `0xf498E77f...D6ba653` | 1,202,096 | 3.83% | 5.28% | `[1, 4, 8, 5, 15]` (5 projects incl. RaidGuild & DappsOverApps) | *(did not vote)* |
| **SEED Gov** *(Program Admin — COI)* | `0x71807Df6...8981aC62` | 366,642 | 1.17% | *Excluded (COI Abstain)* | `[]` (**BLANK** — COI abstention) | `$50K` YES |
| DAOplomats + 2 small holders | `0x0579...`, `0x8bB9...`, `0x0151...` | 13,102 | 0.04% | 0.06% | `[7]`, `[1,16]`, `[4]` | — |

*(Note: Other active DAO delegates from Topic #820 who did not vote in R1 but may join R2 include Kleros Labs `~2.7M–9.5M`, 5pence `~2.4M–8.0M`, Mikko Ohtamaa `~4.4M–4.8M`, d0z3y `~2.1M–2.6M`, Lanski `~1.2M`.)*

### Decisive Whale Psychology Takeaways
1. **Exocortex GmbH (`42.1%` total / `58.1%` non-admin — Brainbot founders):**
   - Voted `BLANK` on **16 out of 16 proactive "pay me to build X" proposals**, yet enthusiastically voted **`$50K` YES** for Blockful's *already-delivered* security engineering (`0xb03c...`) and explicitly endorsed the Impact Pilot concept in Topic #940 Post #6 (`Loring-Exocortex`).
   - **What triggers Exocortex YES:** Completed, working, zero-bullshit engineering that directly solves a real operational or developer-conversion pain point on Brainbot's stack (`shutter-api`, `shutter-sdk`, Keyper sets) **without creating review/maintenance drag or duplicating Brainbot's funded monthly scope**, backed by clean Go tests, live reproducible evidence, and disciplined USD pricing.
   - **What triggers Exocortex NO/BLANK:** Unverified claims, overstated impact, sloppy telemetry bugs (like false-green B2 during a 502!), marketing fluff, or asking for money before work exists.
2. **Jacob Czepluch (`26.5%` total / `36.6%` non-admin — ex-Brainbot 7 yrs + OG Keyper since day 1):**
   - Literally approved **ONLY 1 of 16** Round 1 proposals (`RaidGuild`, `$1,800`). Consistently votes YES on practical infrastructure/security/Keyper proposals (`Keyper Compensation`, `Leaderless Shielded Bids Reference Implementation`, `Proposal Rate Limits`, `Min Threshold 50M`).
   - **What triggers Jacob YES:** Hands-on operator empathy (real failure-path transparency, signer balance/keyper stall visibility, zero-upgrade frictionless tooling), modest/disciplined ask (`$1,800–$2,200`), and honest engineering limitations.
   - **Combined Math:** Winning **Exocortex + Jacob = `21.55M SHU` (`94.7%` of active non-admin R1 VP)** — an insurmountable pass in Approval Voting AND top-tier ranking in Weighted Voting!

---

## 5. Reverse-Analysis of Benchmark Gold Standards

| Benchmark | What They Did Right (Exact Winning Traits) | Direct Lesson to Replicate in ShutterPulse |
| :--- | :--- | :--- |
| **`RaidGuild` (Topic #979, `$1,800`)** — *Only whale-approved R1 app (Jacob `8.33M` + `1.2M` = `9.53M SHU`)* | 1. **Empirical demand proof:** Quoted exact on-chain numbers (`171/209` proposals single-voter majority).<br>2. **Zero-upgrade pragmatism:** Used existing `submitVoteWithSig` rather than demanding contract rewrites.<br>3. **Failure-path honesty:** Explicitly demonstrated late-key miss behavior.<br>4. **Restrained, itemized `$1,800` ask** with zero hype and clean COI disclosure. | Highlight ShutterPulse's **zero-WASM / zero-API-quota / zero-upgrade** drop-in value, showcase real Chiado failure-path logs (`B1` stall + `502` outages), and itemize our `$2,200` (or `$2,000`) ask cleanly by deliverable. |
| **`readykeyper` (Topic #1059, `Stevenhert` / `steven3002`)** — *Explicitly praised in Brainbot's Nov Update (Topic #1083)* | 1. **Reproduce first, fix second:** `M1` proved 4 silent failures with reproducible logs before shipping `M2`/`M3` checks.<br>2. **Public WIP cadence + short demo videos:** Posted M1 (Nov 29) → M2 (Dec 4) → M3 (Dec 8), each with a concrete demo video, PR link, and growing test count (`84` → `113` tests).<br>3. **Zero-secret read-only safety tests:** Proved no keys/secrets are ever printed or leaked.<br>4. **Brutally honest "What it can't see (yet)" section.** | Ship a **90-second live proof demo video** for our Dec 13 WIP post; explicitly highlight our **private-IP scrubbing + zero-Mainnet-quota safety tests**, **18/18 official SDK vectors**, and **explicit "what remains unproven" limitations**. |
| **`Crezno` (Topic #1078, `$2,000`)** — *Cleanest Round 2 formal application posted to date* | 1. **Exact 10-section Topic #1051 structure** (verbatim numbering 1–10) & crisp `<600`-word narrative.<br>2. **Itemized, conservative award rationale:** `A $500 + B $700 + C $500 + D $300 = $2,000`, explaining discounts where partial overlap existed.<br>3. **Explicit AI-tool & zero-token disclosure:** Named `Claude Code`, disclosed prior `$266` bounty as excluded, confirmed `0 SHU`.<br>4. **3-audience "Decisions it enables":** Named exact actions Brainbot, delegates, and operators can take today. | Rewrite `SHUTTER_R2_SUBMISSION_DRAFT.md` Part 2 to match Topic #1051's **exact 10 sections**, include a **4-line itemized USD rationale**, explicitly list **3 concrete next decisions** (Brainbot, migrating dApps like Critter Crumbs, DAO delegates), and keep narrative `<=560` words. |
