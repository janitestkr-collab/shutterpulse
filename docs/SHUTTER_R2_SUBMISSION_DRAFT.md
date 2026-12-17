### 1. Title

[Round 2 Retroactive Grant] — Quiet Ledger / ShutterPulse and two registrations with different reveal outcomes

### 2. Requested award

USD 1,600. I prefer USDC and can accept the DAO’s standard USDC/SHU mix. Proposed Ethereum mainnet address `0xb1b48f550a7E1Fbf618379f4C8eC4642bF953586`.

### 3. Summary

On December 11, two of my automated Chiado registrations succeeded on-chain. One run reached its 120-second polling limit without a key. The other observed a key 6.287 seconds after unlock and recovered the original message. I built ShutterPulse so teams integrating the Shutter API can tell a pending key from a failed local check.

### 4. Contribution and authorship

I’m Quiet Ledger (janitestkr-collab). I built the monitor, JS client, trigger validator and integration audit, added the delay notice on December 16 and completed the evidence export and tests on December 17, 2026. I directed and reviewed AI-assisted code, tests and writing. Shutter provided the API and SDK vectors. [AnthonyCaravello](https://shutternetwork.discourse.group/t/1093/2) explained the outage and suggested the notice. I [implemented it](https://shutternetwork.discourse.group/t/1093/3).

### 5. Workstream connection

Workstream 2 — Shutter API conversion. A timed-message app needs to know what to display after registration. ShutterPulse records key arrival separately from encryption availability and local verification. Operators can inspect both outcomes without a wallet or a new registration.

### 6. Evidence

Compare the December 11 [stalled run](https://gnosis-chiado.blockscout.com/tx/0x65ae44013534e57a35bf025e3146d6012850744033079c65d9d28f3fae5f11c1) and [successful reveal](https://gnosis-chiado.blockscout.com/tx/0xf13eaf798ef41d953a1211f22115896c16533c0354e0e99d8b5121de4eb4298f). The receipts show registration. The client records show what happened after unlock.

<!-- R2:BEGIN -->
{{R2_SNAPSHOT}}
<!-- R2:END -->

[Source and tests]({{PUBLIC_CODE_PERMALINK}}) · [Integration findings]({{PUBLIC_AUDIT_PERMALINK}}) · [Proposed Go fix](https://github.com/shutter-network/shutter-api/pull/144). Run `npm ci`, `npm test` and `node --test scripts/refresh-r2-draft-stats.test.mjs` on the linked revision.

### 7. Result and next decision

Proceed with a Chiado integration trial. After unlock, keep polling on a 404, show a nonfatal notice at 30 seconds and stop the wait timer when the key arrives. Handle a local verification error separately.

Delivery after the six historical cutoffs is unknown. The team did not inspect those runs individually. These observations establish no mainnet delivery guarantee or outside adoption. My mainnet checks read signer balances only. I claim no upstream deployment or Docker integration test of the Go patch.

### 8. Compensation and conflict disclosure

I hold 0 SHU. No part of this work has been paid for. I have no other prior, current or expected compensation, grants, client payments, employment, commercial ties or conflicts related to it.

### 9. Requested award rationale

USD 650 covers the monitor and reviewable exports, USD 600 the tested client, validator and delay handling, and USD 350 the integration audit and documentation. The USD 1,600 covers completed work only. I assign no separate value to a future merge, adoption or ongoing hosting.

### 10. Contact and payment details

Forum @quiet-ledger. Reach me by Discourse message or [GitHub project issue]({{VERIFIED_CONTACT_URL}}). Ethereum mainnet `0xb1b48f550a7E1Fbf618379f4C8eC4642bF953586`.
