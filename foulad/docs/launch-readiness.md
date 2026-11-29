# Bahrain PoC launch readiness (owner decisions and acceptance)

Prepared 2026-11-29 by Sedra Core. Registration stays **invitation-only** until every gate below is signed off.

## 1. Firebase phone authentication audit (production, read-only)

| Item | Finding |
| --- | --- |
| Firebase project | `sedra-d53d4`. Authorized domains: localhost, sedra-d53d4.firebaseapp.com, sedra-d53d4.web.app, sedra.one |
| Production variables | `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `FIREBASE_AUTH_DOMAIN` set. `CUSTOMER_PHONE_SIGNIN=1` (shopper phone sign-in on in the API). `SEDRA_PHONE_VERIFICATION` and `SEDRA_PHONE_PRODUCTION` unset (merchant phone verification off) |
| API advertises | `GET /sedra/customer/auth/providers` returns phone=true, email=false, apple=false, google=false |
| Live shopper sign-in page | https://sedra.one/account/signin shows only an email form. No live surface offers phone sign-in yet |
| Can it send real SMS? | **Only if `sedra-d53d4` is on the Blaze (pay-as-you-go) plan.** Firebase sends verification SMS only on Blaze; on Spark only configured test phone numbers work, with no SMS. I could not read the project's billing: the local `gcloud` login has expired, and signing in again needs the owner. No SMS was sent during the audit |
| Related issue | Email sign-in is unavailable in production (`email=false`: no email provider configured), so real shoppers currently have no working sign-in method on the live page |

Owner action:
1. Open the Firebase console for `sedra-d53d4` > Usage and billing and confirm the plan is **Spark**.
2. Under Authentication > Sign-in method > Phone, keep only fictional test numbers (for example +1 650-555-01xx).
3. Decide whether `CUSTOMER_PHONE_SIGNIN` should stay on in production before real SMS is approved. It is harmless on Spark: real numbers fail with a billing error and no SMS is sent. It does advertise phone sign-in to storefronts that read the providers list.

Policy (unchanged): shopper phone verification is optional. Merchant mobile verification is mandatory for owners, managers and employees: required to create a business now, and for all staff once `phone_requirement=enforced`. Production SMS stays off until the owner approves it.

## 2. Commercial Free plan: proposal for approval

Registration no longer falls back to the catalog default (the internal `development` plan). It now needs an
explicitly configured plan (`free_plan_code`) that is **active, classified `commercial`, and has no prices**.
Otherwise eligibility returns `free_plan_not_configured`, `free_plan_not_commercial` or `free_plan_not_free`.
The development, sandbox and internal-test plans are never offered.

Proposed plan record (created with `POST /sedra/app/admin/plans`, versioned and audited):

| Field | Proposed value |
| --- | --- |
| code | `free` |
| name / display_name | "Free" / "مجاني" (owner to confirm wording) |
| classification | `commercial` |
| prices | none (no card, no charge) |
| is_default | **false** (the default stays internal) |

Entitlements: every value is an **owner decision**. Nothing is pre-filled with commercial allowances.

| Key | Kind | Enforced today | Decision needed |
| --- | --- | --- | --- |
| modules.commerce.physical | module | yes | include? |
| modules.reservations | module | yes | include? |
| modules.marketplace (operate a marketplace) | module | yes | include? (normally no for Free) |
| modules.devices.vending | module (preview) | yes | include? |
| features.website_publishing | feature | yes | include? |
| features.custom_domains | feature | yes | include? |
| features.marketplace_participation | feature | yes | include? |
| features.ai_integrations | feature | recorded only | include? |
| features.advanced_reporting | feature | recorded only | include? |
| limits.media_storage_mb | limit | yes (code default 500 MB when unset) | value |
| limits.staff | limit | yes: members plus pending invitations, checked when inviting and when accepting; unset = unlimited | value |
| limits.locations | limit | yes: stock locations (except vending machines) plus booking locations; unset = unlimited | value |
| limits.stores | limit | not needed today (one website per business) | value (informational) |
| policy free_business_limit (per verified account) | onboarding policy | yes | value (currently 1) |

Planned modules (digital, memberships, subscriptions, events, food, retail POS) cannot be granted until they exist.

Limit enforcement is in place: a value set on the plan is refused with `plan_limit_reached` (`limit_key`, `limit`, `used`) when exceeded. An unset or null limit is unlimited, so existing businesses are never blocked by a missing value.

To apply after approval (Platform Admin, in the app or by API):
1. `POST /sedra/app/admin/plans` with the approved record.
2. `POST /sedra/app/admin/onboarding/policy { key: "free_plan_code", value: "free" }`.

## 3. Platform Admin production acceptance checklist

Run in production by a Platform Admin, using only isolated test records:
- invited emails `*@example.com` or `*.test`;
- fictional phone numbers +1 NXX 555-01XX, verified through the developer provider by the test tooling;
- businesses flagged `test_business` (set automatically for test identities), which are hidden from the public and from reports.

Never use, open or change real merchants (foulad-store, midad-store, foulad-market) beyond the read-only checks marked below.

Skipped Platform Admin tests and the local-only commercial lock tests are **not** sufficient. Every item below must pass in production.

| # | Area | Steps | Expected |
| --- | --- | --- | --- |
| A1 | Registration policy | GET `/admin/onboarding/policy` | `registration_mode=invitation_only`, `phone_requirement=onboarding_only`, `verification_enforcement=new_businesses`, history listed |
| A2 | Public registration guard | POST policy `registration_mode=public` | 409 `phone_verification_not_production_ready` (no change) |
| A3 | Free plan | Create the approved `free` plan; set `free_plan_code=free`; GET `/onboarding` as the test account | eligibility shows `free_plan.code=free`, `card_required=false`; the development plan is never shown |
| A4 | Registration invitation | Create an invitation for `qa-launch-1@example.com`; redeem it signed in as a different test account | `wrong_account`; the right account succeeds; a reused code fails with `invitation_already_redeemed` |
| A5 | Phone requirement | Test account without a phone tries to provision | 403 `phone_verification_required`; after verifying a fictional number, eligible |
| A6 | Provisioning | Save the draft; provision with an Idempotency-Key; repeat the same call | one business, `replayed=true` on repeat, `is_test_business=true`, owner membership, `free` plan, complimentary billing, sedra.one address, setup checklist |
| A7 | Free-business limit | Second provision by the same account with limit 1 | 403 `free_business_limit_reached`; no paid plan created |
| A8 | Commercial lock: orders | `orders.create` via app/MCP on the new unverified business | 403 `business_not_verified` |
| A9 | Commercial lock: checkout | Storefront cart on the business's publishable key → complete | 403 `business_not_verified`; a client-set test-checkout marker alone does not unlock |
| A10 | Commercial lock: reservations | Booking hold on the business | 403 `business_not_verified` |
| A11 | Verification: manual | Enter a fictional licence (`other_licence`), role, declaration; upload a test PDF; submit | `submitted`; appears in `/admin/verifications`; the document opens only through a 5-minute link |
| A12 | Review decisions | start_review → request_info (document) → resubmit → approve with expiry | statuses in order; history shows reviewer, time and reason; owner notified with a deep link |
| A13 | Lock lifted | Repeat A8–A10 | No longer refused for verification reasons |
| A14 | Badge | `/store/sedra/verification` with the business key | verified=true, legal name, reference, last verified; no documents or people |
| A15 | Licence expiry | Approve a second test business with expiry tomorrow; run `/admin/onboarding/expiry/run` | `expiring_soon` and a notice; after expiry (set by a test-only approval with a short date) `expired`, new sales refused, existing orders readable |
| A16 | Suspension | Suspend then reinstate the test business | Sales refused while suspended, restored after; both audited |
| A17 | Multiple businesses | Raise `free_business_limit` to 2 for the test, create a second business, then restore 1 | Separate verification, billing and permissions; the first owner's team cannot see the second |
| A18 | Isolation | Second test owner opens the first business's verification, documents and orders | 403/404 for all |
| A19 | Existing merchants (read-only) | `/admin/onboarding/compatibility` | Real businesses `can_transact_now=true` (`existing_business_transition`) |
| A20 | Clean-up | Suspend or delete the test businesses and revoke unused invitations | No test records visible publicly |

Gaps that need building before this checklist can run end to end in production:
- (a) A licence expiry date in the near future for A15. The approve call accepts any future date, so no gap.
- (b) The approved Free plan (section 2).

## 4. Launch gates (all must be signed off by the owner)

1. Free plan approved and configured (section 2), and its limits enforced.
2. Platform Admin acceptance checklist A1–A20 passed in production.
3. Production SMS approved and verified with a real device, then `SEDRA_PHONE_VERIFICATION=1`, `SEDRA_PHONE_PRODUCTION=1` and `phone_production_ready=true`. Only then may `registration_mode=public` be considered.
4. Shopper sign-in working in production (email provider or Apple/Google configured).
5. Merchant terms version 2026-11-29 published.
6. Business registry: provider decision (see the registry section in merchant-onboarding.md).
