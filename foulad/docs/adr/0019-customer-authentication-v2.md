# ADR 0019: Customer authentication v2 (D15)

Status: proposed (owner decisions 2026-12-02). Slice 1 of the D15 delivery: the checkout policy and the retirement of
the guest, email-code and password paths for customers. Later slices are listed at the end. **Nothing in this change
activates anything:** the release flag is off by default, and no paid service, configuration or billing is touched.

**Context.** The owner decided on 2026-12-02 that every Sedra storefront and marketplace checkout needs an authenticated
customer, that the only customer sign-in methods are a mobile number with a one-time code (primary), Sign in with Apple
and Sign in with Google, and that email codes, email and password, and guest checkout leave the customer experience.
Merchant, vendor and platform-administrator authentication does not change. This supersedes the guest default of
[ADR 0016](0016-checkout-authentication-policy.md) (points 1 and 4 of its policy) and the email-centred customer
methods of [ADR 0017](0017-provider-identity-linking-policy.md). The discovery is in the contracts repository
(`analysis/d15-customer-identity-discovery-2026-12-02.md`).

**Decision (slice 1).**

1. **A release flag, default off.** `SEDRA_CUSTOMER_AUTH_V2=1` switches the policy on (`lib/foulad/customer-auth-v2.ts`).
   Unset (or any other value), customer authentication and checkout behave exactly as under ADR 0016. The owner sets
   it only after a method is configured, so production behaviour changes only when the owner enables it.
2. **Sign-in is the default; guest checkout follows the merchant's policy (flag on).** Amended by the owner on 2026-12-03
   ("Guest checkout should only be available according to the merchant's configured checkout policy"; this replaces
   the 2026-12-02 rule that every checkout needs a signed-in customer). `resolveCheckoutPolicy` returns "required" for
   a business that made no choice (`platform_default` is `sign_in_required`), and honours an explicit
   `settings.checkout.guest_checkout`: `true` allows guests (`source` is `business`), `false` requires sign-in. A cart
   follows its strictest business (a marketplace cart with one guest-allowing and one default business requires
   sign-in). A cart that belongs to no business is held to the platform default. The three enforcement points of ADR
   0016 are unchanged and follow the policy: payment-session creation, `POST /store/carts/:id/complete` and the
   `completeCartWorkflow` validate hook (which also covers payment webhooks and server-side completion). Where sign-in
   is required, the owner of the cart must be the signed-in registered customer with a verified contact.
3. **Fail closed.** With no operational customer method, a checkout that requires sign-in is refused with
   `sign_in_unavailable` (403) and the merchant warning names the real methods. There is no guest fallback for a
   business that requires sign-in; a business that explicitly allows guests is not affected. Operational methods for the policy are: phone,
   Apple, Google. `PHONE_SIGN_IN_ON_WEB` no longer limits phone (the sedra.one phone page exists). A method counts only
   when it is production-ready (ADR 0018 gates still apply), as before.
4. **The guest setting can be turned on.** `checkout.settings.set { guest_checkout: true }` is accepted and stored
   (2026-12-03; `guest_checkout_not_available` is retired and no longer raised); `false` is stored and `null` returns to
   the platform default (sign-in required). There is still no password account for a guest: customer email codes and
   email/password sign-in and registration stay closed (point 5).
5. **Retired for customers (flag on), in the API and in the storefront.**
   - `POST /sedra/customer/auth/email/start` and `.../verify` (and the `/foulad` aliases): 403
     `customer_sign_in_method_retired`.
   - The stock Medusa customer password routes `/auth/customer/emailpass` (login, `register`, `reset-password`, `update`,
     `callback`) and customer self-registration `POST /store/customers`: 403, same reason.
   - `GET /sedra/customer/auth/providers` reports `email: false` (reason `not_offered_to_customers`) and announces
     `customer_auth_v2: true`; the storefront reads that announcement, hides the password link, the email form and
     "continue as guest", and sends the password pages back to the sign-in choices.
   - `GET /store/sedra/carts/:id/checkout-policy` carries `customer_auth_v2` and reports `password_registration: false`.
6. **Not touched.** Merchant, vendor and platform sign-in (`/auth/user/emailpass`, `/sedra/app/auth/*`, the app email
   code namespace `app`), the MCP gateway sign-in, the store-to-store handoff, Apple, Google and phone sign-in
   themselves, and linking (`account/link/*`, including the `link` email-code namespace, which slice 2 revisits).
   Customer accounts created by email codes or passwords are not deleted or changed; their migration is slice 4.
7. **Exempt, as before:** in-person device vending carts (Core completes them for a device). Booking confirmation
   (token access) and sandbox checkout are unchanged in this slice. The owner's rule covers all storefront and
   marketplace checkouts, so bookings with payment are in scope for a later slice; this needs the owner's confirmation.

**Consequences.**

- Turning the flag on while no phone, Apple or Google method is production-ready closes every checkout. This is the
  intended fail-closed behaviour; the owner enables it after configuration.
- Customers who only had an email-code or password sign-in cannot sign in until slice 4 (the explicit claim) ships; do
  not enable the flag for real customers before then if any exist. Production has no real shopper sign-in method today.
- QA identities that used the email-code test credential cannot sign in with the flag on; the phone test-number path
  replaces it in slice 7. Decided 2026-12-02 (coordinator, slice 7): only
  businesses flagged `settings.test_business = true` (the flag source of qa-visibility.ts and production-metrics, never
  a handle prefix) may count a `test_only` phone method as live; a real business never does. Not part of this slice.
- The merchant tool descriptions of `checkout.settings.get/set` still describe the guest default; they are corrected
  when the flag becomes the default.

**Next slices.** (2) Linking and auto-join: no silent join by proven email; phone sessions see their own history, with
step-up only for dormant numbers. (3) International numbers. (4) Migration and explicit claims with an audit trail.
(5) Sign-in UI (EN and AR, resend countdown, WebOTP). (6) Default legal templates. (7) QA path on Firebase test numbers.

## Slices 2 and 4: identity, claims, sessions and data lifecycle (owner decisions 2026-12-02)

All behind `SEDRA_CUSTOMER_AUTH_V2` (off by default; with the flag off nothing below applies and every test of the old behaviour still passes).

1. **No silent join (slice 2).** `signInIdentity` never joins a sign-in to an existing account by email, proven or not. A new
   Apple or Google sign-in whose proven email another account already holds gets its own account (placeholder email, the proven
   address stays on its method) and the answer carries `email_conflict: true, claim_available: true`. A phone number never
   joined by anything but the number (unchanged). Apple, Google and phone can still be added from a signed-in session
   (`account/sign-in-methods`, `account/link/*`), with a fresh proof.
2. **Phone sessions (slice 2).** A number that signs in to an existing account is not dormant (`shopper-phone/identity.ts` refuses
   a dormant number and offers a new account), so the phone session sees the account's own history (`phoneSessionCutoff`
   returns no cutoff). A phone verified by SMS counts as a strong method for the 10 minute step-up. Every `phone_strong` route
   (export, deletion, sign-in method removal, name or email change, order transfer, guest-order claim) now needs a strong
   sign-in within 10 minutes (`auth_time`) for every session type, not only phone sessions.
3. **Explicit claim (slice 4).** `POST /sedra/customer/account/claim/earlier` (and `claim/email-code`): a signed-in session of
   the new method (within 10 minutes) plus a proof of the earlier account (its password, or a one-time code mailed to its
   address) joins the new session's account to the earlier account. The earlier account keeps its orders and history; the
   empty account the new method created is retired; methods, the open cart (criterion 4), saved addresses and business links move.
   A mailed code proves the mailbox, not the account: it is refused for an account whose address nobody proved (409 `claim_email_unproven`; an
   attacker's password registration at the victim's address is never joined by it, and a proven holder wins over such a registration). Wrong proofs
   are limited durably per earlier account (10 a day from any connection, 429 `claim_locked`) and per address and connection.
   A session account that already has orders or reservations is never merged (409 `claim_needs_support`). Audited
   (`customer.account.claimed`, `customer.account.claim_refused`).
4. **Guest orders (slice 4).** `claim-orders` additionally matches a phone verified by SMS only to orders that carry the same VERIFIED number
   (`order.metadata.verified_phone_e164`, written by Core), never a delivery or recipient phone typed at checkout. Core does not stamp that field yet, so
   this path matches nothing until it does. Never at sign-in.
5. **Session.** 30 days rolling, 90 days maximum from the real sign-in (`customer-session.ts`). The refresh keeps `auth_time`; after
   90 days it answers 401 `session_expired`. The storefront cookies follow in the sign-in UI change.
6. **Data lifecycle.** Inactive accounts are closed after 24 months without a sign-in, with a 30 day notice (`INACTIVE_CLOSE_MONTHS`,
   `INACTIVE_NOTICE_DAYS`); closing is the customer's own erasure, order and reservation records stay. Sign-in security records
   (customer sign-in audit entries with masked numbers, SMS counters) are purged after 12 months. A legal or security hold
   (`SEDRA_RETENTION_HOLD=1`, or `metadata.sedra_retention_hold` on a customer) pauses both. Accounts with no verified email (phone only) are never auto-closed (owner decision); they can ask for deletion with a strong sign-in. See `docs/privacy-retention.md`.
   Marketing consent defaults to false everywhere and is not touched by sign-in.

## Slices 3 and 7: SMS plan, international numbers, QA path (owner decisions 2026-12-02)

Behind `SEDRA_CUSTOMER_AUTH_V2`; off: unchanged.

1. **SMS plan, enforced by Core.** Firebase Phone Authentication, 500 SMS a month at most 25 a day. With the flag on, `loadPhoneSmsSettings`
   cuts the stored daily and monthly limits to 25 and 500 on every send (unset = the plan), and the platform admin cannot raise
   them (`sms_cap_exceeded`). The per-number, per-IP, per-source, reCAPTCHA, cooldown and circuit-breaker limits are unchanged.
   Usage against the plan is reported: the platform-admin overview carries `plan` (sent, percent, thresholds 50/80/100% = 250/400/500), and
   each threshold is recorded once a month as the audit entry `platform.shopper_phone.usage_threshold`. Google Cloud budget alerts
   (owner console) are separate and do not stop spending; this does. Production SMS stays off until the owner activates it.
2. **International numbers.** Bahrain first (owner; the Firebase SMS region policy is Bahrain-only): with the flag on the platform default allows Bahrain (+973) only,
   and every other country, the other GCC ones included, needs a platform admin to list it in
   `extra_countries` (SMS settings; the Firebase SMS region policy must list it too), because each country adds price (estimated
   at the top of Google's range, 0.46 USD) and toll-fraud exposure. The phone field defaults to the shopper's explicit choice, then
   the merchant's country (server-side: `settings.country`, the verified identity's country, the time zone, the currency), then the
   storefront region, the locale and Bahrain. None are enabled by default.
3. **QA path.** Only a business flagged `settings.test_business = true` (never a `qa-` handle alone) counts a `test_only` phone method
   as live; a Firebase test number then verifies the contact of a cart whose businesses are all flagged, and an account created with
   a test number carries `sedra_qa_identity` (it can buy only from test businesses). A real business never accepts either; a mixed
   marketplace cart is held to the stricter rule. No SMS is ever sent for a test number.

## Booking deposits and final-confirmation revalidation (criterion 8; owner decisions 2026-12-02)

Behind `SEDRA_CUSTOMER_AUTH_V2`; off: unchanged. This resolves point 7 of slice 1: booking deposits are in scope.

1. **No guest payment bypass.** Starting a booking payment, creating a payment session on the booking's collection (or any payment
   collection without a cart) and confirming a deposit or full-payment booking need a signed-in customer who owns the booking
   (401 `sign_in_required`, 404 for another customer's booking). The engine (`startPayment`, `confirmHold`) refuses a booking without
   a customer as the last stop. A guest can still HOLD a slot (no money moves); the hold follows the person who signs in, with the
   guest access token as proof (`attachGuestBookingForPayment`). Bookings that take no online payment stay open to guests.
2. **Revalidation before the final confirmation.** `POST /store/sedra/carts/:id/checkout-confirmation` recomputes prices, discounts, tax,
   delivery fees and stock from Core's authoritative data and returns the snapshot, `can_confirm` and a one-time token (15 minutes,
   bound to the cart, the customer and the snapshot's fingerprint). Payment-session creation and cart completion require it in
   `X-Sedra-Checkout-Confirmation`. If anything changed: 409 `total_changed` / `stock_changed` / `payment_amount_changed` /
   `confirmation_required`, an EN/AR explanation (both totals and the causes), a fresh `details.confirmation`; nothing is ordered or
   charged until the shopper confirms again. The payment amount must equal the revalidated total for cash on delivery and every online
   method. Completion is idempotent (a cart with its order replays it; concurrent completions of one cart are serialized by a lock) and the
   completion workflow's validate hook re-checks the fingerprint right before the order is created, so a price change during confirmation
   forces reconfirmation. In-person device vending carts are exempt (Core completes them).

## Slice 5 and 6: sign-in UI and default legal templates (owner decisions 2026-12-02)

Storefront behaviour is behind the same flag (the storefront reads `customer_auth_v2` from Core; flag off = the earlier pages, tested).

1. **Premium mobile-first sign-in, EN and AR.** Mobile number first (central page `sedra.one/account/signin/phone`, which holds the SMS
   protections), then Apple and Google as equal alternatives; no email, no password, no guest entry. International numbers: a country selector
   that opens on the merchant's country (Core resolves it server-side from the store key; the store also passes it as `cc` to the central page),
   the number typed nationally or with `+`. The code step is its own page (`/account/signin/phone/code`): `autocomplete="one-time-code"`,
   numeric keyboard, WebOTP where the browser supports it, and a resend countdown that starts where the server says (the SMS cooldown);
   without scripts it still works. Its only script is one inline nonce script and its policy is `script-src 'nonce-...'` with `connect-src 'none'`
   (no third-party host); the number page keeps the ADR 0018 hosts (Firebase App Check, reCAPTCHA) and nothing else; no tracking, no analytics.
   State between steps is in short-lived HttpOnly cookies, never in the URL. Errors are mapped from Core's reason codes to translated
   sentences; Core's text is never shown. WebOTP needs an origin-bound SMS (`@sedra.one #123456`); Core does not control Firebase's message
   format, so it may not trigger (autofill from the keyboard still works).
2. **Return to the same cart.** The store remembers the return path (`fos_next`, validated local path) and tells the central page it holds a cart
   (`cart=1`); the cart cookie never leaves the store. After the handoff the store attaches the cart to the account (existing behaviour) and
   returns to the page the shopper left (the checkout). A claim (`/account/earlier`) moves the cart server-side.
3. **Session cookies.** `fos_ct` and `sedra_ct` last 30 days for a v2 token (14 days otherwise) and are renewed when used more than a day after
   the token was minted (POST `/auth/token/refresh`); after 90 days from the real sign-in the cookie is dropped.
4. **Claim UI.** `/account/earlier` (central account, signed in): the earlier account's email with its password or a mailed code (Core, slice 4).
5. **Checkout reconfirmation UI (criterion 8).** The review step calls `POST /store/sedra/carts/:id/checkout-confirmation`, shows the
   revalidated total and carries the token; the order button is disabled when stock is short or Core cannot confirm. On a 409 the shopper is sent
   back to the review with Core's EN/AR explanation (`fos_reconfirm`, one redirect) and a fresh total.
6. **Default legal templates** (`docs/merchant/legal-templates`): no guest wording; sign-in required; accounts never merged automatically; session 30 days
   rolling and 90 at most; inactive accounts closed after 24 months with 30 days notice; sign-in security records kept 12 months; transaction records kept.
   The Foulad Store's own pages are applied from the owner's `legal-pages-d15.json` at go-live, not by this change.
