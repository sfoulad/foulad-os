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
2. **Sign-in is required on every checkout (flag on).** `resolveCheckoutPolicy` returns "required" for every business,
   whatever `settings.checkout.guest_checkout` holds (the stored value is reported as `business_setting` and ignored;
   `source` is `platform_policy`). A cart that belongs to no business is held to the same rule. The three enforcement
   points of ADR 0016 are unchanged and now apply to everyone: payment-session creation, `POST /store/carts/:id/complete`
   and the `completeCartWorkflow` validate hook (which also covers payment webhooks and server-side completion). The
   owner of the cart must be the signed-in registered customer with a verified contact.
3. **Fail closed.** With no operational customer method, checkout is refused with `sign_in_unavailable` (403) and the
   merchant warning names the real methods. There is no guest fallback. Operational methods for the policy are: phone,
   Apple, Google. `PHONE_SIGN_IN_ON_WEB` no longer limits phone (the sedra.one phone page exists). A method counts only
   when it is production-ready (ADR 0018 gates still apply), as before.
4. **The guest setting cannot be turned on.** `checkout.settings.set { guest_checkout: true }` is refused
   (`guest_checkout_not_available`); `false` and `null` store nothing and return the platform policy.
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
