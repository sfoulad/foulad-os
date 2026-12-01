# Release queue handover to Sedra-Core (2026-12-01)

From the temporary session "Verify shared skills adoption: sedra", closed by owner instruction. Sedra-Core now owns #64, #80, #81 and #98, including their remaining reviews and release requirements. Nothing was merged, deployed or activated. Production SMS and live BENEFIT stay off in code.

Owner rules in force: only Sedra-Core, Sedra-Apple and Mac Guardian are permanent sessions; sub-agents are coordinated internally; the owner is contacted only for owner-level decisions, credentials, financial commitments or final release approvals; no relaying and no repeated approvals.

## Branches and commits (all pushed)

| PR | Branch | Head when handed over | Notes |
| --- | --- | --- | --- |
| #64 | `feat/storefront-s1-fixes` | `650007364f` | Review fixes on top of `6c11770034` (which already fixed the two CodeQL alerts in `test/helpers/harness.mjs`) |
| #80 | `feat/shopper-phone-otp` | `857f6d8704` | IPv6 /64 bucketing |
| #81 | `feat/merchant-phone-core-sms` | `e96f25b22c` | Merge of `857f6d8704` into #81, no force push. This is the current head. The #81 author session was waiting on its acceptance; accept it |
| #98 | `feat/benefit-verification-on-main` | `5d6540a611` | No changes made by this session |

## What was changed

- **#64 (`650007364f`)**: CSP `form-action` now allows the API host and BENEFIT hosts (Chromium blocks the 303 to a gateway page under `'self'`; reproduced in a browser test). The first gateway is preselected when only gateways are offered. `/checkout/complete` takes the delivery option from the cart state saved at the address step, not from a hidden field. A tenant response without `demo_data` no longer opens sandbox checkout. Five new unit tests in `test/unit/checkout-hardening.test.mjs`; all five fail on the old code. Storefront unit suite: 92 of 92.
- **#80 (`857f6d8704`)**: per-source limits count an IPv6 address per /64 (`ipBucket` in `shopper-phone/flow.ts`), with tests. 62 shopper-phone unit tests pass.
- **#81**: merge only. 74 related unit tests pass on the merged head.

## Validation results (no provider contacted, no SMS sent)

- #98 on a local backend with provider stand-ins: `gateways-sandbox-acceptance.mjs` 22 of 22, `payments-acceptance.mjs` 16 of 16, BENEFIT, gateway and payment unit suites 85 of 85.
- #64: storefront unit suites 92 of 92. The 8 end-to-end tests in `storefront.test.mjs` need running dev servers and were not run here (CI runs them).
- NOT run: Postgres integration tests for #80 and #81 (`integration-tests/http/shopper-phone.spec.ts`); the full storefront-to-payment purchase journey (needs wrangler/workerd); anything in a real browser except the CSP check.

Local-setup notes for reproducing the #98 run:
- The cloud shell has preset `DATABASE_URL`, `REDIS_URL` and `FOULAD_DEV_AUTH_SECRET` that override `.env`; override them explicitly and never point at the preset database.
- `FOULAD_DEV_AUTH_SECRET` needs 32 characters or more; `SEDRA_SECRETS_KEY` must be base64.
- After `seed:demo`, run `npx medusa exec ./src/migration-scripts/enable-sedra-gateways.ts`, otherwise gateways report "not enabled in the cart's region".
- Kill stale `@medusajs/cli` processes between restarts. `npm ci` needs npm 11.19.1.

## Outstanding findings

Reviews were done by fresh-context sub-agents on the same model family, not by a human or outside reviewer. Whether that satisfies #98's "one independent security review before merge" is an owner decision (see below).

### #64 (verdict: ready with changes; the blocker-risk item is fixed)
Not fixed:
- Any signed-in shopper can open any order by id at `/order/:id` (`index.tsx`, around lines 777-781); safety relies on unguessable ids. Guests lose the confirmation page after the 1-hour `fos_last_order` cookie.
- Each checkout attempt calls `POST /store/payment-collections` again; a retry after a declined card may fail if Medusa refuses a second collection. Unverified against the backend.
- Low: quantity is not floored in `/cart/add` and `/cart/update`; the hidden `submit_key` is unused; a pending asynchronous payment shows the generic payment error.
- The Tap hosted-page domain (`*.tap.company`) in the CSP is unconfirmed.

### #80 (verdict: approve with changes; safe to merge with SMS off)
- HIGH: any non-empty `assessment_token` reserves the global `rc:d` and `rc:m` budgets before the token is checked and is never refunded, so one caller can exhaust the daily or monthly reCAPTCHA cap and switch phone sign-in off for everyone until UTC midnight. #81 caps the unattributed path but a rotating-IPv6 caller was the remaining vector; the /64 fix narrows it further. The cap design is an owner decision.
- HIGH: `hostOk` is skipped when the request says `client` is not "web". #81 closes it with a per-client site key. #80 must not ship alone.
- MED: `per_ip_day` equals `daily_limit` so one source can use the whole day's budget or trip the breaker; wrong-code lockout of a victim's number; App Check is optional outside production, replayable, and any allowlisted app id token is accepted; the key-lockdown probe only sees keys listed in env; concurrency tests use the in-memory counter store.
- Low: `recaptcha_min_score` may be 0; `burst_limit` is not validated against `daily_limit`; admin audit write failures are swallowed; `linkTo` deletes the old number before attaching the new one; without Redis the per-number lock is per-process.
- Correction to the PR description: `requireStrongRecentSignIn` is the real #77 implementation (already on `foulad/main`), not a stub.

### #81 (verdict: approve with changes; depends on #80 fixes)
- MED: Android and other unsigned merchant traffic share one bucket (3 SMS an hour, 60 assessments a day); junk traffic can lock Android merchants out once phone verification is enforced.
- MED: iOS and Android site keys are not part of the production-readiness check.
- MED: fictional test-number proofs satisfy `activePhone` and `assertStaffPhone` in production (`onboarding/phone.ts`); likely pre-existing.
- MED: merchant phone sign-in has no dormancy or recycled-number check and no step-up (`signInWithPhone`); likely pre-existing.
- Low: the one-time token marker for the `sedra` provider is not a replay control; `assertStaffPhone` caches for 60 seconds; tests miss the Android bucket, missing mobile keys in readiness and test-number proofs in production.
- Do not activate SMS until the key probe reports "locked" for the real client keys and the Google Cloud key restrictions are confirmed (owner action, not verifiable from here).

### #98 (verdict: approve with changes for sandbox merge; no blocker, no browser-forgery path)
- MED: the currency and `udf1` checks fail open when BENEFIT omits them (`sameCurrency`, `sameRef`); `inquire` hardcodes `currency: "bhd"`, so the runtime currency check is vacuous for BENEFIT. Make both mandatory once QA V4 is confirmed on the test terminal.
- MED: a decline on a reused track id is final; if BENEFIT answers a retried track id with the first attempt's result, a paying shopper could end with no order (QA V3). Acceptable in sandbox, must be resolved before live.
- Resolved, not exploitable: payment-session data cannot be altered by a shopper. Medusa's `updatePaymentSessionClientDataWorkflow` merges only into `data.client`, which no gateway code reads.
- Low: the hex `trandata` (with the tranportal password, static IV) is in the shopper-visible `redirect_url` (BENEFIT kit design; sandbox credentials only); `*.localhost` is accepted by `localStandIn` (local development only).
- The loopback and host-override rules are already covered by `gateway-hosts.unit.spec.ts`.

## Pending owner-level decisions (for Sedra-Core to bring to the owner when relevant)
1. Whether sub-agent review satisfies #98's independent review requirement, or a named human reviewer is needed.
2. #80 reCAPTCHA assessment cap design (finding above).
3. #81 merchant phone identity findings (test-number proofs, recycled numbers, step-up) and whether they are in scope for the first release.
4. The Tap CSP host, once Tap is enabled.
5. BENEFIT: send the provider list below; open the live gate only after V2, V3 and V4 are answered and the review is signed off.

## Other items
- Skills configuration: `sedra-quality-gates` is not available in cloud sessions (plugins never install; `sedra-agent-skills` is not in the environment's Repositories; the startup hook looks for `/home/user/sedra/foulad/apps/backend`, which a sparse checkout omits). Mac Guardian owns the resolution; do not investigate further.
- A Mac-side session "Sedra testing & release governance skill" is still open and asks whether to merge `sedra-ios#10`, `sedra#95` and the Build 13 test results. That belongs to Sedra-Apple and Sedra-Core.

## Appendix: BENEFIT provider requirements and questions

### A. What we need BENEFIT to provide (requirements)

1. Test (sandbox) merchant terminal for Foulad Store: tranportal id, tranportal password, 32-character resource key, and confirmation that the terminal is active on `https://www.test.benefit-gateway.bh`.
2. The official integration document for the protocol you will certify us on (classic `PaymentHTTP.htm?param=paymentInit` with encrypted `trandata`, or the hosted JSON API `payment/API/hosted.htm`), plus the official merchant kit version.
3. Written confirmation that the tranportal is enabled for **inquiry** (action 8) over server-to-server HTTPS, if that needs enabling.
4. Test card numbers, expected results and amounts for: approved, declined, cancelled by shopper, timeout, risk denial.
5. Outbound IP addresses or any allow-listing BENEFIT requires from our server (Railway, Bahrain/EU egress), and the inbound IPs/ranges BENEFIT uses for the merchant notification POST.
6. The certification checklist and process for going live (test cases, evidence, timeline, who signs off), and the separate certification for refunds (action 2).
7. Live terminal provisioning steps and what BENEFIT needs from Foulad (commercial registration, bank/acquirer sponsor, settlement account).
8. Fees, settlement cycle, and the dispute/chargeback process (commercial, for your records).

### B. Technical questions

### Inquiry (server-to-server verification; this is the security-critical part)
1. Is the inquiry endpoint `POST {host}/payment/tranPipe.htm?param=tranInit` with a plain XML `<request>` body? If not, what are the exact endpoint, content type and fields?
2. We send: `id`, `password`, `action=8`, `amt`, `currencycode=048`, `trackid`, `transid` (= track id), `udf5=TrackID`. Which fields are required, which are ignored, and is `transid` meant to be the original transaction id or the track id?
3. What are the exact response tag names (`result`, `tranid`, `trackid`, `amt`, `paymentid`, `ref`, `auth`, `udf1`-`udf5`, `error_code_tag`, `error_text`, currency)? Please provide sample responses for each result.
4. Complete list of `result` values and their meaning. We treat `CAPTURED` and `APPROVED` as paid; `NOT CAPTURED`, `NOT APPROVED`, `DENIED BY RISK`, `HOST TIMEOUT`, `FAILURE(SUSPECT)`, `DECLINED`, `FAILED` as failed; `CANCELED`, `CANCELLED`, `VOIDED` as cancelled. Is anything missing or wrong? Which results are final and which can still change?
5. **QA V2:** does the inquiry echo the amount (`amt`) for every result, including failures? We fail closed if it is missing.
6. **QA V3:** if a track id is paid more than once, or the shopper retries with the same track id, which attempt does the inquiry answer? Is a track id allowed to be reused, and for how long is it unique?
7. **QA V4:** is `udf1` always echoed back in the inquiry? If yes we will make it mandatory.
8. Is the currency echoed in the inquiry? Which tag, and which value format (`048` or `BHD`)?
9. What exactly does the inquiry return when the shopper has not paid yet, or has abandoned the page (we expect `IPAY0100263` "transaction not found")? How long after payment is the inquiry guaranteed to reflect the result?
10. Rate limits on the inquiry. We call it on each status check and on reconciliation.
11. Is the transaction timestamp or settlement status available in the inquiry?

### Checkout request
12. Classic or hosted JSON: which is the supported, recommended protocol for a new integration in 2026? If hosted JSON, is the `result` field `paymentId:url` or the whole URL? (Our code assumes `paymentId:url`; a third-party guide reports the whole URL.)
13. Allowed length and characters for `trackid` (we send up to 20 alphanumeric characters) and for each `udf` field. Are `udf1`-`udf5` returned unchanged?
14. Are `responseURL` and `errorURL` required to be pre-registered for the terminal, and must they be HTTPS on a fixed domain? Our return URL is per payment session on our API host.
15. Language codes: we send `langid=USA`. Is Arabic (`ARA`) supported on the hosted page, and what is the correct value?
16. Amount format: we send three decimals for BHD (for example `12.500`). Confirm.
17. Session timeout on the hosted page, and what the shopper sees/what we receive if it expires.

### Response authenticity (security)
18. `trandata` is AES-256-CBC with a fixed IV (`PGKEYENCDECIVSPC`) and no MAC, so it is malleable. Does BENEFIT offer any authenticated response (HMAC, signature, newer algorithm such as AES-GCM) for the browser return or the merchant notification? Sedra will not trust browser-delivered results either way and relies on the inquiry; please confirm that this approach is acceptable to BENEFIT.
19. Does BENEFIT send a merchant notification (server POST to the response URL)? From which IPs, with which format and retry policy? Can it be disabled?

### Refunds and operations
20. Refund API (action 2): required fields, whether partial refunds are supported, time window, and certification steps. Today Sedra refuses API refunds; refunds are done in the BENEFIT portal.
21. Reversal/void of an authorisation, and daily cut-off/settlement time.
22. Support and escalation contact, and a status/maintenance notice channel.

### C. Decisions for you (not for BENEFIT)
- Which protocol to certify on (after answer 12).
- When to open the live gate (after V2, V3, V4 and the inquiry format are confirmed on the test terminal and the independent security review is done).
- Whether API refunds are in scope for the first live release.

### D. Evidence we will send BENEFIT with the certification request
- Sandbox test run results from our acceptance scripts (`gateways-sandbox-acceptance.mjs`, `payments-acceptance.mjs`) once re-run against the real test terminal.
- Screens and flow of the shopper journey in English and Arabic.
