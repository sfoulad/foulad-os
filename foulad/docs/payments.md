# Payment provider architecture (Bahrain and GCC)

## Design

Payments are Medusa **payment module providers**. Each tenant lists its enabled
providers in `foulad_tenant.settings.payment_providers`. Regions enable providers
for checkout. Sedra never stores, receives or logs card data: hosted payment
pages and tokens stay with the PSP.

| Provider | Status | Notes |
| --- | --- | --- |
| `foulad-sandbox` | **Implemented and tested** | Deterministic scenarios (success, decline, pending + signed webhook), capture, partial refunds with over-refund protection, cancellation, HMAC-SHA256 webhook verification. Development only. |
| Tap Payments | Recommended first live provider | Hosted checkout and token API with BENEFIT debit, Apple Pay, mada, KNET, cards; Bahrain merchant onboarding. Needs merchant account and test keys. |
| BENEFIT Payment Gateway (BPG) | Via acquiring bank, or via Tap / other aggregators | Direct integration needs the bank-issued merchant kit and agreement; no public self-serve API. |
| BenefitPay (wallet) | Via the merchant programme or an aggregator | QR / in-app flows; requires merchant enrolment. |
| MyFatoorah | Option | REST API (initiate/execute payment, webhooks) with Bahrain support. Needs merchant account. |
| Amazon Payment Services | Option | Hosted checkout and API. Needs merchant account. |

**No live gateway was integrated:** that requires merchant agreements, sandbox
credentials and your approval. Nothing here invents a PSP API. Each live provider
will be a provider module implementing `AbstractPaymentProvider` with
authorize/capture/refund/cancel, webhook verification (`getWebhookActionAndData`)
and idempotency keys, tested against the PSP sandbox before any real transaction.

## Lifecycle (as implemented)

1. Checkout creates a payment collection and a session with the tenant's provider.
2. `authorizePayment` → order placed (Medusa `completeCartWorkflow`).
3. Capture by staff, by AI only through the approval flow, or by a device after dispensing.
4. Refunds: AI requests → human approval → `refundPaymentWorkflow`.
5. Webhooks: `/hooks/payment/foulad-sandbox_foulad-sandbox`, signature required.
6. Reconciliation: payments, captures and refunds are Medusa records; the sales and
   audit reports reconcile against PSP settlement files (provider-specific, planned).

## Currency

BHD is the default store currency (3 minor digits). The Bahrain region applies 10%
VAT through Medusa's tax module. Storefronts format with `Intl.NumberFormat` and 3 decimals.

## Current WooCommerce gateways

Not determined: the public WooCommerce Store API of fouladstore.com did not respond
during this work (its migration was in progress), and nothing was changed on those
sites. Please confirm which gateways and merchant accounts each store uses.

## Merchant gateways: CrediMax, BENEFIT, Tap (2026-11-29)

Status: **implemented, pending credentials and provider verification**. No provider has been contacted; the email drafts stay unsent until the owner approves. Live collection and vendor payouts stay off.

**Architecture.**
- **Providers:** each gateway is a Medusa payment provider in `src/modules/payment-gateways`, one per mode:
  - `pp_tap-sandbox_sedra` / `pp_tap_sedra`
  - `pp_credimax-sandbox_sedra` / `pp_credimax_sedra`
  - `pp_benefit-sandbox_sedra` / `pp_benefit_sedra`
  Sandbox ids contain "sandbox", so existing reports classify them as test data with no extra logic.
- **Whose credentials:** every payment uses the credentials of the business that owns the cart or booking. The business is derived on the server from the payment session (cart or booking, then sales channel, then business), never from client input.
- **Adapters:** `lib/foulad/gateways/{tap,credimax,benefit}.ts` implement checkout, status lookup, refund, connection test and webhook verification.
- **Credentials:** stored AES-256-GCM sealed (`SEDRA_SECRETS_KEY`, Railway only). They are write-only: no API, app, MCP tool or storefront ever returns them.
- **CrediMax hosts:** limited to `*.gateway.mastercard.com`, so a merchant setting cannot send credentials elsewhere.

**Payment flow.**
1. The storefront creates a payment session with `data.return_url`, which must be on the business's own website.
2. The provider's hosted page takes the payment. CrediMax needs the gateway's Checkout script, so `/sedra/payments/pay/{session}` on the API host opens it; storefronts never run scripts.
3. The provider returns the shopper to `/sedra/payments/return/{session}`. That route records only the provider's reference (Tap `tap_id`, CrediMax `resultIndicator`, BENEFIT encrypted `trandata`), then sends the shopper to the storefront's `/checkout/return`.
4. Completing the cart runs `authorizePayment`, which asks the provider for the truth:
   - Tap: `GET /v2/charges/{id}`.
   - CrediMax: retrieve the order, and the result indicator must match.
   - BENEFIT: the decrypted result with a matching track id.
   The provider's amount and currency must equal the session's. A redirect alone never completes an order.
5. Webhooks (`/hooks/payment/{provider}`) are verified (Tap `hashstring` HMAC with the secret key; CrediMax `X-Notification-Secret`). Even then, the status is re-read from the provider before anything is recorded.

**Refunds, reconciliation and reporting.**
- **Refunds:** `orders.refund` (approval required) calls the provider's refund API through Medusa's refund workflow.
- **Reconciliation:** `GET /sedra/app/businesses/{t}/payments/reconciliation` compares each gateway payment's captured and refunded amounts with the provider's records. It is read-only.
- **Reporting:** payments appear in the merchant ledger (`/payments/transactions`, `/payments/summary`), the sales reports and the dashboard. They are always merchant money, never Sedra revenue. Sandbox accounts produce sandbox data, which production reports exclude.

**Merchant setup in Sedra Apple.**
- `GET /payment-providers` returns the form fields and `pending_requirements`.
- `POST /businesses/{t}/payments/accounts` with sandbox credentials.
- `…/verify` makes a real check with the provider, with no money moving.
- `…/enable` works for sandbox only.
- Live accounts are refused (`live_payments_not_authorized`). Turning live collection on later needs the owner's approval, a verified live account, and `SEDRA_LIVE_PAYMENTS_ENABLED=1`.
- Real merchants offer sandbox gateways only in a preview session (controlled test checkout).

**Still pending (external).**
- **Tap:** test keys to verify; account approval for live.
- **CrediMax:** a TEST merchant profile and API password; the webhook secret from Merchant Administration; approval for live.
- **BENEFIT:** the official merchant kit and a test terminal. Its message format, hosts, refund path and inquiry action are implemented from the common BENEFIT/FSS kit format and must be confirmed. Hosts can be overridden with `BENEFIT_SANDBOX_URL` and `BENEFIT_LIVE_URL`.

**Tests.**
- `src/lib/foulad/__tests__/gateways.unit.spec.ts` covers the adapters against fake provider responses.
- `tools/e2e/gateways-acceptance.mjs` runs the whole flow on qa-shop against a stand-in Tap server, locally only.
