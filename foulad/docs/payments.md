# Payment provider architecture (Bahrain and GCC)

## Design

Payments are Medusa **payment module providers**. Each tenant lists its enabled
providers in `foulad_tenant.settings.payment_providers`. Regions enable providers
for checkout. Foulad OS never stores, receives or logs card data: hosted payment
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
