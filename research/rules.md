# Shutter DAO 0x36 Impact Pilot — Round 2 Authoritative Rules & Governance Constraints

- **Verified As Of:** `2026-12-09 15:08 KST` (`2026-12-09 06:08 UTC`)
- **Primary Sources Verified Live:**
  - [Topic #1051 — Round 2: Grant Guide & Application Template](https://shutternetwork.discourse.group/t/1051) (`SEEDGov`, posted `2026-11-17`)
  - [Topic #940 — Shutter DAO 0x36 Impact Pilot Program RFC / On-Chain Proposal #184](https://shutternetwork.discourse.group/t/940) (`Rika_AxiaNetwork`, passed Sep 2026)
  - [Topic #962 — Impact Pilot Program Reporting Thread](https://shutternetwork.discourse.group/t/962) (`SEEDGov`, updated through `2026-11-13`)
  - [Topic #1032 — Impact Pilot Pitch Day & Kellogg Logic Model](https://shutternetwork.discourse.group/t/1032) (`SEEDGov`, Oct 2026)
  - [Topic #1080 — Incident Report: oSnap Drain of Shutter DAO 0x36 Safe on Gnosis Chain](https://shutternetwork.discourse.group/t/1080) (`Loring-Brainbot`, `2026-12-03`)
  - [Topic #1083 — Brainbot Update for November 2026](https://shutternetwork.discourse.group/t/1083) (`Loring-Brainbot`, `2026-12-04`)

---

## 1. Program Mandate, Budget Pool & Payout Mechanics

| Parameter | Exact Rule / Verified Value | Source |
| :--- | :--- | :--- |
| **Round 2 Nature** | **Retroactive Grants ONLY.** Recognizes **completed, verifiable contributions** finished by the deadline. Speculative future plans, pitches, awareness/outreach alone, or untested concepts do **not** qualify. | Topic #1051 |
| **Program Pool** | Total open contribution pool = **`$14,000` (`USDC + SHU`)** (70% of `$20,000` pilot budget; `$3,000` SEEDGov admin + `$3,000` Axia design). Round 1 had a `$7,000` pool and disbursed **`$0`** (0 of 16 applicants reached 50% approval). Nominal Round 2 pool = **`$7,000`**, with up to **`$14,000`** total unspent in the pilot pool (final allocation controlled by DAO Snapshot vote). | Topic #940, Topic #962 Post #4/#7, Topic #1083 |
| **Payout Chain & Currency** | **Ethereum Mainnet Safe** (`USDC + SHU` per DAO terms). Paid after DAO approval. | Topic #940, Topic #1051, Topic #1080 |
| **Wallet Requirement** | **Personal / directly controllable EOA wallet address required.** Contract addresses (e.g., a DAO Safe like RaidGuild's Baal contract) are rejected by SEEDGov during the submission check. | Topic #979 Post #2 (`SEEDGov`) |
| **KYC** | **Zero KYC** stated in program rules; awardees must provide an accurate payment address and may be asked to clarify evidence/disclosures before payout. | Topic #1051 |
| **Post-oSnap Security Context** | On `2026-11-27`, an attacker drained `~$34,400` SHU/WXDAI LP from Shutter DAO 0x36's **Gnosis Chain Safe** via a fake unchallenged oSnap proposal. UMA deprecated oSnap on Gnosis Chain; DAO governance runs on **Snapshot X on Ethereum Mainnet** with hardened proposal thresholds (`50M SHU`, 1/24h rate limit). Delegates are hyper-focused on **verifiability, operational security, and zero-trust evidence**. | Topic #1080, Topic #1083, Snapshot |

---

## 2. Exact Schedule & Operational Cutoffs (UTC + KST)

| Milestone | Official Date (UTC) | Korea Standard Time (KST) | Operational Action for ShutterPulse |
| :--- | :--- | :--- | :--- |
| Round 2 Launch | `2026-11-16` (Guide posted `2026-11-17`) | `2026-11-16` / `11-17` | Completed |
| **ShutterPulse WIP Thread Target** | **`2026-12-13` – `2026-12-14`** | **`2026-12-13` – `12-14`** | Warm Discourse account to **TL1** first; post WIP feedback thread after 4+ days of continuous Worker + Canary telemetry & P0 upgrades |
| **ShutterPulse Formal Submission Target** | **`2026-12-20`** | **`2026-12-20`** | 24–36h safety buffer ahead of cutoff; insert live 11-day telemetry & CSV/JSON export link; lock strict `<=600`-word narrative |
| **Official Completed-Work & Evidence Deadline** | **`2026-12-21 23:59 UTC`** | **`2026-12-22 08:59 KST`** | **HARD CUTOFF.** All claimed work, repos, deployments, and evidence must be live and public before this timestamp. |
| **DAO Award Vote (Snapshot)** | **`2027-01-08`** | **`2027-01-08`** | Snapshot vote in `shutterdao0x36.eth` (SEEDGov committed to fixing R1's Blank-vote 50% denominator flaw + encouraging delegate rationales). |
| **Award Payments** | **`2027-01-15`** | **`2027-01-15`** | Disbursed from Ethereum Mainnet Safe to verified payout address (`0xb1b48f550a7E1Fbf618379f4C8eC4642bF953586`). |

---

## 3. Active Workstreams & Eligibility Gate (Topic #1051)

Every contribution must be completed & evidenced by `2026-12-21` and materially advance at least one active Shutter workstream:

1. **Private voting deployments and revenue** (fee-bearing path, Snapshot PPVV/CRV, commit-reveal, real-world election).
2. **Shutter API conversion** (**SHUTTERPULSE PRIMARY WORKSTREAM**): *"Work that moves a specific Shutter API use case toward a working test, mainnet/production deployment, accountable operator decision, or credible commercial path."*
3. **Encrypted-mempool adoption** (validator, EIP, operator, coalition adoption without duplicating Brainbot/EF/LUCID/client-team core work).
4. **Concorde and shared-agent deployments** (named operator, functioning deployment, measurable operational learning, decision-ready finding).
5. **Exceptional contribution outside 1–4** (only with similarly direct, evidenced connection to a current public Shutter priority + reusable value).

### 8 Mandatory Minimum Eligibility Criteria (All Required)
1. **Completed work** by `2026-12-21`.
2. **Reviewable evidence** — public & independently verifiable: repository, deployment, test record, accepted/submitted change, decision memo, partner confirmation, onchain transaction, operating artifact, or **reproducible dataset**.
3. **Clear authorship** — explicitly separate what the applicant personally delivered vs. upstream/other contributors (and disclose AI coding tools transparently).
4. **Active-workstream fit** — direct evidenced connection, not general thematic similarity.
5. **Material contribution** — advanced a concrete technical, operating, deployment, product, or commercial decision.
6. **No duplicate compensation** — disclose all prior, current, or expected compensation (bounty/client/grant/Brainbot). Work already paid for is ineligible; distinct out-of-scope follow-on work is eligible ONLY if prior bounty/scope is disclosed upfront (Topic #940 Post #3).
7. **Proportionate request** — amount must be demonstrably reasonable relative to delivered value (itemized rationale strongly expected).
8. **Honest limitations** — must identify meaningful gaps, dependencies, negative findings, and undone work.

### Explicit Disqualifiers
- Future plans, pitches, or untested concepts.
- Generic ecosystem research, contact lists, awareness activity, or event attendance.
- Content without a demonstrated technical, operating, adoption, or decision outcome.
- Prototypes with no identified operator, user, or reviewable outcome.
- Work materially duplicating an existing funded/owned Shutter workstream (e.g., Brainbot's monthly grant deliverables in Topic #1082).
- Material misrepresentation, undisclosed duplicate compensation, or unverifiable claims.

---

## 4. Strict 600-Word Narrative Cap & Mandatory 10-Section Template

> **HARD LIMIT (Topic #1051):** **600-WORD MAXIMUM FOR THE APPLICATION NARRATIVE.**
> **Excluded from the 600-word count ONLY:**
> 1. Title (`[Round 2 Retroactive Grant] — [Applicant / contribution name]`)
> 2. Evidence links and transaction hashes
> 3. Payment address
> 4. Compact compensation and conflict disclosures

**Required Public Forum Post Structure (Exact 10 Sections — Do NOT Collapse or Omit Any Section):**

1. **Title** — Exact prefix: `[Round 2 Retroactive Grant] — [Applicant / contribution name]`
2. **Requested award** — Amount requested in USD + proposed Ethereum Mainnet payment address.
3. **Summary** — 3–5 sentences: what work was completed, why it matters, and the specific Shutter priority it advanced.
4. **Contribution and authorship** — What you personally delivered; when it was completed; who else contributed and in what capacity (include explicit AI-tool disclosure as modeled by `Crezno` in Topic #1078).
5. **Workstream connection** — Which active workstream; what specific problem, deployment, decision, or opportunity moved forward; why this is more than general thematic alignment.
6. **Evidence** — Public verification links: repos, commits, releases, reproducible instructions, live deployments, tx hashes, test outputs, dashboards, reproducible SLA CSV/JSON datasets, methodology & limitations.
7. **Result and next decision** — What changed because of this work? What concrete decision can Shutter, a counterpart, or an operator now make? What remains uncertain or unproven? (**Honest limitations** belong prominently here.)
8. **Compensation and conflict disclosure** — Compact disclosure of any prior/current/expected grant, client payment, employment, token holdings (`0 SHU`), commercial relationship, or COI. State clearly whether any part was already paid for.
9. **Requested award rationale** — Itemized explanation of why the USD ask is proportionate to the completed work and value delivered.
10. **Contact and payment details** — Forum handle, contact method (GitHub/email), and Ethereum Mainnet payment address.

> **Compliance Safety Margin:** Target **`500–560` narrative words** (strictly under 600 even under the strictest word counter that counts section headings or hyphenated tokens).

---

## 5. Governance Roles, Submission Gate & Voting Mechanics

| Entity | Official Mandate | Strategic Implication |
| :--- | :--- | :--- |
| **SEEDGov** (Program Administrator) | Administers a **public pass/fail submission check** before Snapshot voting: checks required evidence, disclosures, workstream connection, completed-work record, and payment info. Does **NOT** select winners. Incomplete/unsupported applications are returned for correction or excluded with public rationale. | Following Topic #1051's exact 10-section schema + `<600` words + EOA wallet guarantees clean **PASS** on first pass. Submitting by **Dec 20** leaves a 24–36h window if SEEDGov asks any clarifying question before cutoff. |
| **Axia Network** (Design & Contributor Support) | Designed templates/rubric, ran clinics, writes final learning report. Explicitly **barred** from administering payouts, selecting winners, or receiving pool rewards. Abstained (`Blank`) in R1 due to COI (`8.26M SHU`). | Do not expect YES votes from Axia (`8.26M SHU`) or SEEDGov (`367K SHU`). |
| **Brainbot GmbH** (Core Dev Team) | Explicitly **NOT** an R2 reviewer, eligibility gatekeeper, or award selector; endorsement is **not required** to apply. | **HOWEVER**, Brainbot's founders (`Heiko F`, `Luis`, `Loring`) vote as delegate **`Exocortex GmbH`** (`13.22M SHU` = `42.1%` total R1 VP / **`58.1%`** of non-admin VP!). Verifiable upstream PRs (`#144`) and live operational utility directly move Exocortex's vote. |
| **Shutter DAO 0x36** (Final Authority) | Decides awards via **Snapshot vote on Jan 8, 2027** (`shutterdao0x36.eth`). In R1, two-phase voting was used: Phase 1 Approval Voting (`>=50%` YES of participating SHU VP) → if total approved asks `<= pool`, all pass; if `> pool`, Phase 2 Weighted Voting ranks funded projects until pool exhausted. | In R1, Blank votes (`21.9M` of `31.4M SHU`) were counted in the denominator, blocking all 16 apps. SEEDGov acknowledged this in Topic #962 Post #9 and committed to adjusting R2 voting + encouraging delegate rationales. Even after that fix, **Exocortex (`13.22M`) + Jacob Czepluch (`8.33M`) control `94.7%` of active non-admin VP**. |

---

## 6. Discourse Forum Operational Rules (TL1 Warm-Up Gate)

- **Trust Level 0 (TL0) Restrictions Confirmed Live:** New Shutter Discourse accounts cannot send private messages (confirmed by `IvanVanjaKablar` in Topic #1058 Post #1) and hit Discourse's default **max 2 hyperlinks per post** / **1 image** spam guard, which will block or auto-hide a link-rich Round 2 application!
- **Mandatory TL1 Warm-Up Procedure (Before Dec 13 WIP Post):**
  - Enter at least **5 topics**, read at least **30 posts**, and spend at least **10–15 minutes** reading across Shutter DAO threads (e.g., Topics #1051, #962, #1059, #1078, #1083, #1080).
  - Verify Trust Level upgrades to **Basic (TL1)** in user profile badges before posting the Dec 13 WIP feedback thread so all evidence links, screenshots/diagrams, and the Dec 20 formal application publish cleanly without Akismet/TL0 auto-flags.
- **No Unsolicited Mass-Tagging / DM Spam:** Reference `@Loring-Brainbot` or relevant delegates **only** with concrete, verifiable technical evidence (reproducible bug, PR, or live telemetry) in public forum threads—mirroring `readykeyper` (Topic #1059) and `Crezno` (Topic #1078).
