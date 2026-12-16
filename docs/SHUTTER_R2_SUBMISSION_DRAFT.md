### 1. Title

[Round 2 Retroactive Grant] Quiet Ledger / ShutterPulse timed reveals on Chiado

### 2. Requested award

**$2,000 USD** payable to Ethereum mainnet address `0xb1b48f550a7E1Fbf618379f4C8eC4642bF953586`.

### 3. Summary

A successful registration did not guarantee a reveal. In the Dec 8–16 Chiado snapshot ending at 07:30 UTC on Dec 16, all 13 registrations confirmed on-chain. Six reached the 120-second polling limit during the outage. All seven observed after recovery decrypted locally, with a median key wait of 6.29 seconds. ShutterPulse turns those results into a reusable integration check and a 30-second delay notice for app developers.

### 4. Contribution and authorship

I am Quiet Ledger ([janitestkr-collab](https://github.com/janitestkr-collab)), solo author of the monitor, pure-JS client, event-trigger validator, conversion audit, 30s reveal-delay guidance module, and Go patch. I used AI assistants for scaffolding, tests, and drafting under my supervision. Shutter supplied the staging API and SDK test vectors. In [Forum #1093](https://shutternetwork.discourse.group/t/1093/2), AnthonyCaravello explained the Chiado bootnode outage and suggested a user notice after about 30 seconds. I implemented the guidance and [reported the change back to the thread](https://shutternetwork.discourse.group/t/1093/3).

### 5. Workstream connection

**Workstream 2 — Shutter API conversion.** An integration team can tell whether registration failed, the key is still pending, or a released key failed local verification. It can keep polling while showing a delay notice at 30 seconds. The DAO can review the timing evidence without registering a new identity. The same work documents five conversion blockers, provides a 31.88 KB pure-JS client checked against 18 SDK vectors, and proposes a [Go fix for malformed error responses](https://github.com/shutter-network/shutter-api/pull/144).

### 6. Evidence

- [Live Observatory](https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev) · [Overview API](https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev/api/overview) · [Rolling SLA JSON](https://shutterpulse.quiet-ledger-27a12e8884b5.workers.dev/api/export/sla?format=json). Day 9 snapshot spans December 8-16, 2026 through 07:30 UTC: 737 probes with 717 healthy encryption-data checks (`97.29%` uptime) and 21 samples recording a 5xx on at least one Chiado endpoint (counts can overlap), plus 722 confirmed multi-JSON 400 detections (`B2`).
- **6 outage stalls (Dec 8-11 UTC).** Chiado Eon-16 registrations [1](https://gnosis-chiado.blockscout.com/tx/0xf1608efb8079d0ff9b7fcc9c8b8c4539def0ca16a155befa257055ad78cf50bc), [2](https://gnosis-chiado.blockscout.com/tx/0xcb061ceeadfa514925d497bfc2231fc7321bda9d2b009ab1de8a57e8f1dbec80), [3](https://gnosis-chiado.blockscout.com/tx/0xfb10dd4b74196e5c0cd3e025ef38cffad97d4e48769bccdb64123bee6ddbe40f), [4](https://gnosis-chiado.blockscout.com/tx/0xdfda4d43b26ea0d6585ec64d5198ed673380d7df1d092eee998c150abbcb0ebb), [5](https://gnosis-chiado.blockscout.com/tx/0x956fd51204af0ebac6e19c5b3729b969e47f4044df2f266e40b9bce7a2a14ba5), [6](https://gnosis-chiado.blockscout.com/tx/0x65ae44013534e57a35bf025e3146d6012850744033079c65d9d28f3fae5f11c1) confirmed on-chain and timed out after 120s of HTTP 404 key polls. The six timeouts fell within the outage window described by [AnthonyCaravello](https://shutternetwork.discourse.group/t/1093/2). The team did not inspect each registration individually.
- **7/7 post-recovery round trips (Dec 11-16 UTC).** Registrations [7](https://gnosis-chiado.blockscout.com/tx/0xf13eaf798ef41d953a1211f22115896c16533c0354e0e99d8b5121de4eb4298f) (`6,287 ms`), [8](https://gnosis-chiado.blockscout.com/tx/0x366073b4f0e39dc170210a0218594041f8af1298b80413884e368810398c7422) (`5,712 ms`), [9](https://gnosis-chiado.blockscout.com/tx/0xbb187d47948a692dda2be7802cb818077fe39f0333595290f995e53ae77ea79e) (`7,273 ms`), [10](https://gnosis-chiado.blockscout.com/tx/0xc39117631e388fa9c52c1ded64ed64c1b061f60642408195f74782655769a5af) (`6,008 ms`), [11](https://gnosis-chiado.blockscout.com/tx/0xa2bd9f95ba6885869e95b1ee5875e66f0ef791f181df734c18922f0729e0dff7) (`13,328 ms`), [12](https://gnosis-chiado.blockscout.com/tx/0x1fb9144fc0f57beb904400440971b211659f581bd94018e05533b9b52bbc35fc) (`5,866 ms`), and [13](https://gnosis-chiado.blockscout.com/tx/0x5daa9736fdb3ebf0e065fb3c9f6f0e8772ff7d272ed269d30a9adb2595cdb9d4) (`11,876 ms`) all returned keys in 5.71s-13.33s (`6.29s` median, `0/7 at or above 30s`) and passed `plaintext_match: true` and `api_decrypt_commitment_match: true`.
- **Core feedback shipped (`3b37fd1`).** Implemented `packages/shared/src/telemetry-guidance.ts` (`SHUTTER_REVEAL_DELAY_THRESHOLD_MS = 30_000`, `classifyRevealDelay`, `isChiadoBootnodeOutageStall`, `computeCanaryRecoveryStats`), outage zone annotation + `shutter-api#128` 26h mainnet benchmark reference on Live Pulse, and an interactive/live 30s Reveal Delay Guard in the BLS12-381 Workbench that freezes release latency on HTTP 200 key arrival and keeps local decrypt/verify errors separate from key-release delays.
- [MIT repository](https://github.com/janitestkr-collab/shutterpulse) · [Conversion audit](https://github.com/janitestkr-collab/shutterpulse/releases/download/v1.2.0/ShutterPulse-Conversion-Audit.pdf). `npm run test:all` passes 63/63 local tests (23 crypto including 18/18 official SDK vectors, 14 shared, 26 worker).
- [Go PR shutter-network/shutter-api#144](https://github.com/shutter-network/shutter-api/pull/144) proposes a single JSON error response for invalid triggers, regression tests, and a corrected README example.

### 7. Result and scope

Seven of seven observed post-recovery Chiado runs decrypted. The median key wait was 6.29 seconds and the longest was 13.33 seconds. For context, AnthonyCaravello [reported](https://shutternetwork.discourse.group/t/1093/2) a 6.4-second median and 14.8-second maximum over 1,437 mainnet rounds in 26 hours ([monitor details](https://github.com/shutter-network/shutter-api/issues/128)). The networks, sample sizes and polling intervals differ.

**Scope.** Delivery after the six 120-second cutoffs is unknown. Our mainnet checks read signer balances only. The Go Docker integration suite was not run against a deployed patch.

### 8. Compensation and conflict disclosure

I hold 0 SHU. No part of this work has been paid for. I have no other prior, current, or expected compensation, grants, client payments, employment, commercial ties, or conflicts related to it.

### 9. Requested award rationale

The DAO can reuse the monitor to triage a delayed reveal, the client to verify plaintext, and the regression tests to review the proposed API fix. The $2,000 covers completed work: $600 for the 24/7 monitor, 14-day SLA rollup, and exports; $600 for the reusable pure-JS BLS12-381 client, event-trigger validator, and 30s reveal-delay guidance module; $450 for the upstream Go patch and regression tests; and $350 for the conversion audit and documentation.

### 10. Contact and payment details

Forum handle `@quiet-ledger`. Contact me by Discourse message or via [GitHub](https://github.com/janitestkr-collab). Ethereum mainnet address `0xb1b48f550a7E1Fbf618379f4C8eC4642bF953586`.
