# ADR 0016: Checkout authentication policy
Status: accepted (2026-11-30, owner decision)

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
   have an account to check out. Only email and password registration is available right now."
   Guests are refused; a shopper who registers with email and password can sign in and check out
   (see below).
3. **Marketplace carts follow the strictest policy among participating merchants** (the storefront
   owner and every vendor with an item in the cart), and this is communicated before checkout
   details are collected.

Existing merchant configurations are preserved: no data migration, `tenant.settings` is only read;
an explicit `true` or `false` keeps its meaning.

**Enforcement points** (`foulad/apps/backend/src/lib/foulad/checkout-policy.ts`):

| Point | Where | Rule |
| --- | --- | --- |
| Payment-session creation | `POST /store/payment-collections/{id}/payment-sessions`, `checkoutSignInSessionGuard` (customer authentication added to this route, unauthenticated requests allowed) | Same as completion: the requester must be the signed-in customer who owns the account cart, so nobody else can start a session on someone's cart. Runs before any gateway takes money. Device vending carts never use this route (Core creates their sessions directly). |
| Cart completion (HTTP) | `POST /store/carts/{id}/complete`, `checkoutSignInGuard` | The requester must be the signed-in customer who owns the account cart. |
| Cart completion (any path) | `completeCartWorkflow` validate hook, `workflows/hooks/complete-cart-guards.ts` | Cart-level rule for payment webhooks and server-side completions (no requester): the cart must belong to a registered customer account; device vending carts with a server-stored vend transaction for that exact cart are exempt (cart metadata never counts). Skipped when the cart already has its order, decided by the order link alone, not `completed_at` (webhook redelivery returns the existing order). |
| Before checkout details | `GET /store/sedra/carts/{id}/checkout-policy` | Read-only: the effective policy for the cart and the requester. |

The cart's policy is the strictest of its businesses (`checkoutPolicyOfCart`). The business list is
read strictly: if the marketplace listings cannot be read, the read is retried once, then the
request fails closed with `503 unavailable` instead of dropping a vendor's requirement. Strict reading
applies to every marketplace cart, including one where every business is on the default (guest
checkout): while the listings read keeps failing, `POST /store/carts/{id}/complete` and payment-session
creation answer 503 for that cart too. A webhook completion in that state fails, and if the payment was
already captured, `completeCartWorkflow`'s compensation refunds it (see Money safety). Accepted: a
temporary outage must not drop a vendor's requirement.

**A signed-in customer who owns the cart meets the requirement, so letting them check out is not a
bypass** (lead decision, 2026-11-30). This holds even while no sign-in method is live (they are already
signed in); everyone else is refused with `sign_in_unavailable`.

**What "a sign-in method is available" means.** Customer sign-in methods are platform-wide
(`customerProviders` in `lib/foulad/customer-auth.ts`): passwordless email code, Apple, Google and
phone. A business's requirement is available when at least one is live. This definition is kept as is
(lead decision, 2026-11-30).

Medusa's email and password route (`/auth/customer/emailpass`, with `POST /store/customers` to
register) is always open and is not counted. It is reachable from the Sedra storefront UI: "Sign in
with a password" on the sign-in page and `/account/register` create and sign in a customer with
`has_account = true` (the email is not verified). A guest can therefore create an account this way,
the storefront attaches the cart to it on sign-in, and the cart then satisfies the requirement. This is
accepted: it is a real registered account. The owner is still deciding whether unverified email and
password accounts should satisfy a requirement, so all the wording (merchant warning and shopper
messages) lives in one place, `CHECKOUT_AUTH_COPY` and `PASSWORD_REGISTRATION_OPEN` in
`checkout-policy.ts`; the `sign_in_unavailable` texts mention email and password only while the flag
is on. The flag changes only the wording, not enforcement: to stop unverified password accounts from
satisfying a requirement, `mayCompleteCart` and `cartSignInCheck` would need a verified-email check.
The cart policy response and refusals carry `password_registration` and the shopper `user_message`;
the storefront shows that message and links to `/account/register?next=%2Fcheckout` when password
registration is open (the return path is validated as a safe local path, so the shopper comes back
to checkout after registering). (The Sedra Apple app was not checked from this repository.)

**Error codes** (store routes; top-level `code` is always `sign_in_required`, the reason is in
`error.details.reason`, `error.user_message` is `{ en, ar }`):

| Reason | HTTP | `error.code` | Meaning |
| --- | --- | --- | --- |
| `sign_in_required` | 401 | `unauthenticated` | Not signed in; sign in and retry. |
| `cart_not_signed_in` | 403 | `forbidden` | Signed in, but the cart is not this customer's account cart. |
| `sign_in_unavailable` | 403 | `forbidden` | No counted sign-in method is live: "This store requires an account to order. Create one with email and password, or contact the store." |

`error.details` also carries `sign_in_methods`, `password_registration` and, when known, `businesses: [{ handle, name }]`
(the businesses that require sign-in). The completion hook throws `not_allowed` with
`Reason: <reason>` at the end of the message.

Cart policy response (`GET /store/sedra/carts/{id}/checkout-policy`, fixed public shape, no
`fields` parameter):
`{ checkout: { sign_in_required, sign_in_available, reason: null | "business_policy" |
"marketplace_strictest" | "sign_in_unavailable", businesses: [{ handle, name }], sign_in_methods,
password_registration, may_checkout, refusal_reason, user_message: null | { en, ar } } }`.
The Sedra storefront shows the notice above the contact and address form (English and Arabic) and
hides the forms when the shopper cannot check out.

**Money safety.** The session guard refuses before a payment session exists, so for new sessions a
webhook-time refusal is unreachable. Residual case: the policy changes (a business switches to
"sign-in required", or sign-in methods go offline) between session creation and the payment webhook
for a guest cart. Completion is then refused and no order is created:
- payment already captured (a `successful` webhook captures before completing the cart):
  `completeCartWorkflow`'s compensation (`compensatePaymentIfNeededStep`) refunds it and recreates the
  payment session. The refund is best effort: if the provider refuses it, the error is logged and the
  refund must be made by hand.
- payment only authorized at the provider (an `authorized` webhook): completion authorizes the session
  only after the hook, so Sedra records no payment; the provider's authorization hold is not voided
  by Sedra and lapses on the provider's schedule.
Accepted (review of 2026-11-30); operators see the refusal (`Reason: sign_in_required` or
`sign_in_unavailable`) in the logs. The manual refund and void procedure, with the audit trail, is in
[runbook.md](../runbook.md) ("Payment taken but checkout refused").

**The same residual case for the delivery option** (added 2026-11-30, PR #74). The completion hook also refuses a
cart whose delivery option can no longer be used (`Reason: delivery_option_unavailable`, see
`lib/foulad/delivery-option-guard.ts`): it was disabled, deleted or does not belong to the cart's businesses. The
payment-session and completion routes refuse it up front (409 `delivery_option_unavailable`, after the sign-in
guards), so a webhook-time refusal needs the merchant to change the option between session creation and the
webhook. A captured payment is then refunded by the same compensation, with no order and no message to the
shopper. Accepted; so support can explain the refund, the hook logs a warning (cart, cause, option, business) and
writes an audit row (`checkout.complete.delivery_option_refused`, status `denied`). Same runbook procedure.

**Regression tests.**
- `foulad/apps/backend/src/lib/foulad/__tests__/checkout-policy.unit.spec.ts`: default guest,
  existing configurations unchanged, requirement never dropped, saving with a warning,
  `sign_in_unavailable`, strictest policy, strict listings, vending exemption not claimable through
  cart metadata, cart notice reasons, refusal shapes.
- `foulad/apps/backend/src/workflows/hooks/__tests__/complete-cart-guards.unit.spec.ts`: the
  registered validate hook (webhook-driven completion).
- `foulad/apps/backend/src/api/__tests__/checkout-sign-in-middlewares.unit.spec.ts`: the
  registered middleware chain (customer authentication before both guards), session and completion
  guards (only the signed-in owner starts a session or completes), and the cart policy route.
- `foulad/apps/storefront/test/checkout-notice.test.mjs`: the storefront notice.

**Consequences.** Clients (storefront, Sedra Apple) read the cart policy before asking for checkout
details and handle 401/403 `sign_in_required` by reason. Customer sign-in methods are platform-wide
today (`customerProviders`), so "available" is the same for every business.
