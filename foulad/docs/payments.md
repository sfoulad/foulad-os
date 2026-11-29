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
- **BENEFIT:** confirm the classic tranportal flow on the test terminal.
  - Default flow (updated 2026-11-29, checked against the merchant's earlier WooCommerce integration):
    - `PaymentHTTP.htm?param=paymentInit` with a hex AES-256-CBC `trandata` parameter string. The IV is `PGKEYENCDECIVSPC`; the key is the 32-character terminal resource key.
    - The result is posted back as an encrypted parameter string (`paymentid`, `result`, `auth`, `ref`, `tranid`, `trackid`, `amt`, `udf1-5`) or as `ErrorText`.
  - Optional: the hosted JSON API, with the account field `protocol` set to `hosted_json`.
  - Test host: `https://www.test.benefit-gateway.bh`. Overrides: `BENEFIT_SANDBOX_HOST`, `BENEFIT_LIVE_HOST`.
  - Still to confirm on the test terminal: refund (action 2) and inquiry (action 8).
  - BHD only.

**Tests.**
- `src/lib/foulad/__tests__/gateways.unit.spec.ts` covers the adapters against fake provider responses.
- `tools/e2e/gateways-acceptance.mjs` runs the whole flow on qa-shop against a stand-in Tap server, locally only.
- `tools/e2e/gateways-sandbox-acceptance.mjs` covers BENEFIT, CrediMax and Tap. It runs locally only, with stand-ins and a fictional BENEFIT key, so no provider is contacted. Cases:
  - success, declined, cancelled, expired and duplicate payments
  - wrong amount
  - a BENEFIT result replayed onto another payment, or forged without the key
  - CrediMax refund only after approval
  - secrets never echoed (including to AI)
  - live accounts refused
  - audit events
  Backend: `TAP_API_URL=http://localhost:9311 CREDIMAX_API_BASE=http://localhost:9313`. Both overrides are ignored in production.

**Owner setup (when the test credentials are ready).** Never send credentials in chat or email to Sedra.
1. In the Sedra app: Business → Payments → Add gateway → choose **Sandbox**.
2. Enter the test credentials:
   - BENEFIT: Tranportal ID (test alias), Tranportal password, terminal resource key.
   - CrediMax: the `TEST…` merchant id and API password.
   - Tap: `sk_test_…` and `pk_test_…`.
3. Choose **Verify**, then **Enable**. Test on the QA business or in a preview session, using the providers' published test cards.
4. Live stays disabled until the sandbox results are reviewed and the owner approves. Then set `SEDRA_LIVE_PAYMENTS_ENABLED=1` and connect each live account separately.

Merchant ids and portal details are kept only in the encrypted account settings, never in this repository.

## Offline payments (2026-11-29)

Money a business receives outside an online gateway: cash on delivery, cash at pickup, bank transfer, card terminal and cash in store. One ledger serves orders and reservations, and later POS.

**Configuration (owners).** `payments.offline_methods.set`, or `POST /sedra/app/businesses/{t}/payments/offline-methods`, enables each method and sets its labels, customer instructions (en/ar) and, for bank transfer, the bank name, account name, IBAN (validated), SWIFT and reference instructions. Website checkout offers only enabled methods that fit the delivery choice:
- cash on delivery with delivery options;
- cash at pickup with pickup points;
- bank transfer with either;
- card terminal only with `offer_at_checkout: true`;
- cash in store never.

The server checks this again when the payment session is created. The store API returns them as `offline_methods` in `GET /store/sedra/payment-providers`.

**Placing an order** with an offline method (provider `pp_offline_sedra`, session data `{ method }`) creates the order with an *authorized* payment only: nothing is paid. The dashboard shows `awaiting_offline_payment`.

**Recording money (people only, never AI).**
- `payments.record` takes `{ order_id | booking_id | target, amount, method, reference?, received_at?, note?, attachment?, allow_duplicate? }`.
- Full or partial payments are accepted, never more than the outstanding amount (`409 exceeds_outstanding`).
- A recorded payment is refused (`409`) when:
  - it reuses the reference of an active payment with the same method (`duplicate_reference`);
  - it matches the same amount and method recorded within the last 10 minutes (`possible_duplicate`), unless `allow_duplicate` is set;
  - it is dated in the future (`received_at_in_future`);
  - it has more decimals than the currency allows.
- For orders, each record is a real Medusa capture on the order's offline payment, so `paid_total`, `outstanding` and reports follow recorded money. Payment status stays separate from order and fulfillment status.

**Corrections.**
- `payments.reverse { record_id, reason }` adds a reversal entry; the original stays and shows `reversed {by, at, reason}`. The amount is owed again: it uses a payment refund plus an order transaction, with no credit line, so the order value is unchanged. Reports exclude reversals from both paid and refunds.
- `payments.refund_record` records money given back offline (reason required). It is a normal Medusa refund, so the order value goes down and the refund shows in reports. It is limited to money that was recorded offline; gateway payments are refunded with `orders.refund`.
- `payments.confirm` marks a record as checked against the bank statement or cash drawer; amounts are unchanged.
- `payments.records.attach` adds a receipt (PNG, JPEG or PDF, at most 2 MB). Receipts are kept privately in the database and downloaded from `GET …/payments/records/{id}/attachment`. Only people who may record or confirm payments can download them.

**Every record** carries:
- business, order or reservation, kind (payment, refund or reversal) and method;
- amount, currency, `received_at`, reference and note;
- `recorded_by {id, name}`;
- `source: "manual"` and `verification: "manually_recorded"`; gateway payments are `provider_verified`;
- the Medusa payment, capture and refund ids.

Records are append-only, and every action is in the audit log.

**Permissions.** These are business permissions on top of roles (`lib/foulad/permissions.ts`):

| Permission | Default |
| --- | --- |
| `payments.record` | managers |
| `payments.confirm` | managers |
| `payments.refund_record` | managers |
| `payments.reverse` | owners |

Owners always hold every permission. They grant or withdraw a permission per team member, or return it to the default, with `team.permissions.set { member_id, permission, allowed: true | false | null }`. `team.permissions.list` and `team.members.list` show each member's effective permissions. Overrides are stored in the business settings (`permission_overrides`).

**Reports.**
- `reports/sales` and `reports/transactions` classify orders by offline method (`cash_on_delivery`, `bank_transfer`, …).
- Order money comes from Medusa's order summary: the original order total, captured money and refunds.
- Reservations use the booking's paid amount.
- All of it is merchant money, never Sedra revenue.
- Earlier, reports read the top-level `paid_total` and `refunded_total` fields, which the query engine leaves empty, so "paid" showed 0. That is fixed.

**Reservations.** `bookings.payment.record` (unchanged input) now writes to the same ledger. Prefer `payments.record { booking_id }`.
