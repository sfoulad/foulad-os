# ADR 0016: Checkout authentication policy
Status: accepted (2026-11-30, owner decisions; decision 4 added the same day)

**Context.** A business can ask customers to sign in before placing an order (settings
`checkout.guest_checkout = false`). The first implementation had a fail-safe: while no customer
sign-in method was live, a "sign-in required" choice was reported as not enforced and guests could
check out. Marketplace carts can contain products from several businesses with different choices.

**Decisions.**
1. **Guest checkout is the default for new businesses.** Merchants can explicitly require customer
   authentication. `SEDRA_SIGN_IN_REQUIRED_DEFAULT` stays unset (guest); setting it to `1` changes
   only businesses that made no choice. A business's explicit choice always wins.
2. **A merchant's sign-in requirement is never silently bypassed.** If no supported customer
   sign-in method is available, checkout is prevented and the reason is explained; it is never let
   through as a guest. The fail-safe is removed. Saving "sign-in required" while no method is live is
   allowed (it is the merchant's explicit choice); the response carries a warning: "Shoppers must
   sign in with a verified email to check out, and no customer sign-in method is available right
   now, so checkout is refused." Guests are refused.
3. **Marketplace carts follow the strictest policy among participating merchants** (the storefront
   owner and every vendor with an item in the cart), and this is communicated before checkout
   details are collected.
4. **Unverified email-and-password accounts must not satisfy a merchant's mandatory sign-in
   requirement until email ownership is verified** (owner decision, 2026-11-30). When a business
   requires sign-in, the signed-in cart owner's account must have a proven email
   (`customerHasProvenEmail` in `lib/foulad/customer-auth.ts`): one of its sign-in methods is an
   email code, or Google or Apple with an authoritative email (`methodEmailProven`, ADR 0017). A
   password-only account is refused with reason `email_unverified`. Customer metadata is never trusted
   for this (shoppers can write it). The check is wider than `customerEmailProven` (proven method
   email equal to the account email) on purpose: when a proven address is already held by an
   unproven password account, ADR 0017 creates a separate account with a placeholder email and keeps
   the proven address on its sign-in method, and that account must qualify.

Existing merchant configurations are preserved: no data migration, `tenant.settings` is only read;
an explicit `true` or `false` keeps its meaning.

**Enforcement points** (`foulad/apps/backend/src/lib/foulad/checkout-policy.ts`):

| Point | Where | Rule |
| --- | --- | --- |
| Payment-session creation | `POST /store/payment-collections/{id}/payment-sessions`, `checkoutSignInSessionGuard` (customer authentication added to this route, unauthenticated requests allowed) | Same as completion: the requester must be the signed-in customer who owns the account cart, with a proven email, so nobody else can start a session on someone's cart. Runs before any gateway takes money. Device vending carts never use this route (Core creates their sessions directly). |
| Cart completion (HTTP) | `POST /store/carts/{id}/complete`, `checkoutSignInGuard` | The requester must be the signed-in customer who owns the account cart, with a proven email. |
| Cart completion (any path) | `completeCartWorkflow` validate hook, `workflows/hooks/complete-cart-guards.ts` | Cart-level rule for payment webhooks and server-side completions (no requester): the cart must belong to a registered customer account with a proven email (`email_unverified` otherwise); device vending carts with a server-stored vend transaction for that exact cart are exempt (cart metadata never counts). Skipped when the cart already has its order, decided by the order link alone, not `completed_at` (webhook redelivery returns the existing order). |
| Before checkout details | `GET /store/sedra/carts/{id}/checkout-policy` | Read-only: the effective policy for the cart and the requester. |

The cart's policy is the strictest of its businesses (`checkoutPolicyOfCart`). The business list is
read strictly: if the marketplace listings cannot be read, the read is retried once, then the
request fails closed with `503 unavailable` instead of dropping a vendor's requirement. Strict reading
applies to every marketplace cart, including one where every business is on the default (guest
checkout): while the listings read keeps failing, `POST /store/carts/{id}/complete` and payment-session
creation answer 503 for that cart too. A webhook completion in that state fails, and if the payment was
already captured, `completeCartWorkflow`'s compensation refunds it (see Money safety). Accepted: a
temporary outage must not drop a vendor's requirement.

**A signed-in customer who owns the cart, with a proven email, meets the requirement, so letting them
check out is not a bypass** (lead decision, 2026-11-30; proven email per decision 4). This holds even
while no sign-in method is live (they are already signed in and verified); a signed-in owner without a
proven email gets `email_unverified`, everyone else `sign_in_unavailable`.

**What "a sign-in method is available" means.** Customer sign-in methods are platform-wide
(`customerProviders` in `lib/foulad/customer-auth.ts`): passwordless email code, Apple, Google and
phone. Since decision 4, a requirement counts as available (`sign_in_available`) when a method that
proves an email is live: email code, Apple or Google. Phone sign-in is still listed in
`sign_in_methods` but proves no email, so it no longer counts, and a phone-only account gets
`email_unverified` (open owner question: should a phone-verified account satisfy a requirement?).

Medusa's email and password route (`/auth/customer/emailpass`, with `POST /store/customers` to
register) is always open and is not counted. It is reachable from the Sedra storefront UI: "Sign in
with a password" on the sign-in page and `/account/register` create and sign in a customer with
`has_account = true`, without verifying the email. Under decision 4 such an account does not satisfy
a requirement until its email is proven. Registration still creates the account; the notice says the
email must be verified before ordering (`registration_note`), and the storefront links to
`/account/register?next=%2Fcheckout` (validated as a safe local path) only while a method that proves
an email is live. Otherwise there is no registration link, because a new password account could not
verify. All wording lives in one place, `CHECKOUT_AUTH_COPY` in `checkout-policy.ts`;
`PASSWORD_REGISTRATION_OPEN` only drives `password_registration`, the note and the link, never
enforcement. (The Sedra Apple app was not checked from this repository.)

**How a password-only shopper verifies.** The `email_unverified` message names the live methods
that prove an email ("Verify your email to place your order: sign in with an email code, Google or
Apple."), and the storefront's "Verify your email" link opens the sign-in choices
(`/account/login?next=%2Fcheckout`).
- On the web, signing in with an email code, Google or Apple does not join the unproven password
  account (ADR 0017): the shopper is signed in to the account that holds that proven method (a new
  one, with a placeholder email when the password account holds the same address). The storefront
  moves the cart to it on sign-in, and checkout continues. The password account's earlier orders stay
  on that account.
- Apps can instead link Google or Apple to the signed-in password account
  (`POST /sedra/customer/account/sign-in-methods`, within 10 minutes of sign-in); the account then
  qualifies and keeps its history. The web storefront has no such button yet.

**Production today (2026-11-30).** `GET https://api.sedra.one/sedra/customer/auth/providers` returns
`{"phone":true,"email":false,"apple":false,"google":false}`, and phone codes are test numbers only.
No method that proves an email is live, so at a business that requires sign-in: `sign_in_available` is
false, the merchant sees the "checkout is refused" warning, guests get `sign_in_unavailable`, and a
signed-in password-only shopper gets `email_unverified` with "This store requires a verified email to
order, and email verification isn't available right now. Please contact the store." Nobody can verify,
so no shopper without an already proven method can order there. **Open owner question:** enable email
codes (or Google or Apple) on production before any business requires sign-in, or provide another
verification route.

**Error codes** (store routes; top-level `code` is always `sign_in_required`, the reason is in
`error.details.reason`, `error.user_message` is `{ en, ar }`):

| Reason | HTTP | `error.code` | Meaning |
| --- | --- | --- | --- |
| `sign_in_required` | 401 | `unauthenticated` | Not signed in; sign in and retry. |
| `cart_not_signed_in` | 403 | `forbidden` | Signed in, but the cart is not this customer's account cart. |
| `sign_in_unavailable` | 403 | `forbidden` | No counted sign-in method is live: "This store requires a verified account to order, and account verification isn't available right now. Please contact the store." |
| `email_unverified` | 403 | `forbidden` | Signed-in owner without a proven email: "Verify your email to place your order: sign in with an email code, Google or Apple." (lists only the live methods; with none live, says verification isn't available and to contact the store). |

`error.details` also carries `sign_in_methods`, `password_registration` and, when known, `businesses: [{ handle, name }]`
(the businesses that require sign-in). The completion hook throws `not_allowed` with
`Reason: <reason>` at the end of the message.

Cart policy response (`GET /store/sedra/carts/{id}/checkout-policy`, fixed public shape, no
`fields` parameter):
`{ checkout: { sign_in_required, sign_in_available, verified_email_required, reason: null |
"business_policy" | "marketplace_strictest" | "sign_in_unavailable", businesses: [{ handle, name }],
sign_in_methods, password_registration, may_checkout, refusal_reason (adds "email_unverified"),
user_message: null | { en, ar }, registration_note: null | { en, ar } } }`.
The Sedra storefront shows the notice above the contact and address form (English and Arabic) and
hides the forms when the shopper cannot check out.

**Money safety.** The session guard refuses before a payment session exists, so for new sessions a
webhook-time refusal is unreachable. Residual case: the policy changes (a business switches to
"sign-in required", or sign-in methods go offline) between session creation and the payment webhook
for a guest cart, or (once decision 4 is deployed) a password-only account whose payment session was
started before the deploy. Completion is then refused and no order is created:
- payment already captured (a `successful` webhook captures before completing the cart):
  `completeCartWorkflow`'s compensation (`compensatePaymentIfNeededStep`) refunds it and recreates the
  payment session. The refund is best effort: if the provider refuses it, the error is logged and the
  refund must be made by hand.
- payment only authorized at the provider (an `authorized` webhook): completion authorizes the session
  only after the hook, so Sedra records no payment; the provider's authorization hold is not voided
  by Sedra and lapses on the provider's schedule.
Accepted (review of 2026-11-30); operators see the refusal (`Reason: sign_in_required`,
`sign_in_unavailable` or `email_unverified`) in the logs. The manual refund and void procedure, with the audit trail, is in
[runbook.md](../runbook.md) ("Payment taken but checkout refused").

**Regression tests.**
- `foulad/apps/backend/src/lib/foulad/__tests__/checkout-policy.unit.spec.ts`: default guest,
  existing configurations unchanged, requirement never dropped, saving with a warning,
  `sign_in_unavailable`, `email_unverified` (owner, webhook path, cart notice, wording by live
  methods, registration note), strictest policy, strict listings, vending exemption not claimable through
  cart metadata, cart notice reasons, refusal shapes.
- `foulad/apps/backend/src/lib/foulad/__tests__/customer-proven-email.unit.spec.ts`: which methods
  prove an email (password and phone do not).
- `foulad/apps/backend/src/workflows/hooks/__tests__/complete-cart-guards.unit.spec.ts`: the
  registered validate hook (webhook-driven completion), including `email_unverified`.
- `foulad/apps/backend/src/api/__tests__/checkout-sign-in-middlewares.unit.spec.ts`: the
  registered middleware chain (customer authentication before both guards), session and completion
  guards (only the signed-in owner with a proven email starts a session or completes), and the cart
  policy route (`email_unverified` before checkout details).
- `foulad/apps/storefront/test/checkout-notice.test.mjs`: the storefront notice.

**Consequences.** Clients (storefront, Sedra Apple) read the cart policy before asking for checkout
details and handle 401/403 `sign_in_required` by reason. Decision 4 changes behaviour for existing
password-only shoppers at businesses that require sign-in: they must verify their email first. Customer sign-in methods are platform-wide
today (`customerProviders`), so "available" is the same for every business.
