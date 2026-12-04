# ERP gateway contract (Core side)

Mirrors `gateway/sedra_erp_gateway.py` and `adapter/sedra_erp_adapter.py` in sfoulad/sedra-erp (read at its default
branch on 2026-12-04). The ERP repository is authoritative; this page records what Core sends. Decision: ADR 0021.

## Transport

- Private network only. Core reaches the gateway at `SEDRA_ERP_GATEWAY_URL`; it never calls ERPNext directly.
- Allowlist (exact method and path): `POST /api/method/sedra_erp.api.apply_event`, `GET /api/method/ping` (public).
  Anything else answers 404 without reaching ERPNext. Redirects are never followed by Core.
- Body at most 256 KiB, `Content-Type: application/json`, no chunked encoding.

## Signed headers

| Header | Value |
| --- | --- |
| `X-Sedra-Key-Id` | `SEDRA_ERP_KEY_ID` (Core's service identity) |
| `X-Sedra-Timestamp` | Unix seconds; the gateway accepts 120 s either way |
| `X-Sedra-Nonce` | 32 hex characters from a CSPRNG (at most 64, used once) |
| `X-Sedra-Business` | The business's ERP id, `^[a-z0-9]{4,40}$` (Core: `"sb"` + 30 hex of sha256(tenant id), stored once) |
| `X-Sedra-Signature` | hex HMAC-SHA256(`SEDRA_ERP_SIGNING_SECRET`, `METHOD\nPATH\nBUSINESS\nTIMESTAMP\nNONCE\nsha256hex(body)`) |

`erp-client.unit.spec.ts` reproduces the Python `signing_string()` and `sign()` byte for byte with a fixed vector.

## apply_event body

```json
{ "company": null, "ev": { "type": "order.invoiced", "event_id": "ord_<order id>:invoiced", "...": "..." } }
```

The two keys are the adapter's `apply_event(company, ev)` arguments. `company` is the ERP site's company name when ERP
has reported it (`foulad_erp_business.erp_company`), otherwise `null` (open question 1).

`order.invoiced`

| Field | Value |
| --- | --- |
| `event_id` | `ord_<order id>:invoiced` |
| `order_id` | Core order id (the adapter's `sedra_order_id`) |
| `date` | Order date in the business timezone, `YYYY-MM-DD` |
| `customer_id` or `walkin_key` | Core customer id, or `"walkin"` when the order has no customer |
| `customer_name` | Customer display name (or `"Walk-in customer"`); no email, phone or address is ever sent |
| `lines[]` | `{ sku, qty, price }`: `sku` = variant SKU, else variant id, else line id; `price` = net unit price before VAT, after discounts, 3 decimals |
| `core` | Core's figures for reconciliation, ignored by the adapter: currency, VAT registration, item subtotal, discount, item tax, shipping, total |

`payment.captured`

| Field | Value |
| --- | --- |
| `event_id` | `pay_<payment id>:captured` |
| `order_id` | The order the payment collection belongs to |
| `date` | Capture date in the business timezone |
| `amount` | Captured amount, 3 decimals |
| `psp_fee` | Not sent (Core has no provider fee data yet) |
| `core` | Currency and provider id, ignored by the adapter |

## Responses and Core's handling

| Answer | Core |
| --- | --- |
| 2xx with `{"message": "<document name>"}` | `applied`, document name stored |
| 2xx without a document name | retried |
| network error, timeout, 408, 425, 429, 5xx (502 `upstream` included) | retried with exponential backoff |
| 403 `{"error":"forbidden"}` (business has no ERP site) | waits, business stays `requested` |
| any other 4xx (401, 404, 413, 417 `ValidationError` ...) | dead letter, reason `http_<status>[:<exc_type>]` |

Only the status and Frappe's `exc_type` class name are kept; ERP messages and bodies are never stored or logged.

## Open questions for the ERP side

1. `sedra_erp.api.apply_event` is allowlisted but not in the repository. Confirm the whitelisted signature
   `apply_event(company, ev)` with a JSON body `{company, ev}`, and that it resolves the site's single company when
   `company` is null (or tell Core where to read the company name).
2. Response shape: confirm `{"message": "<document name>"}` for both event types.
3. Provisioning trigger: who creates the site after Core records `requested`, and how ERP reports `provisioning`,
   `ready` (with the company name), `suspended` and `failed` back to Core.
4. 403 ambiguity: the gateway's own 403 and an ERPNext `PermissionError` 403 are told apart only by the body. A distinct
   reason (for example `{"error":"no_site"}`) would make it explicit.
5. Item mapping: the adapter uses `sku` as the ERPNext `item_code` and posts stock (`update_stock: 1`). Who creates the
   ERP items for Core variants, and what happens to a line whose SKU has no item (today a permanent 417)?
6. VAT: the adapter always applies the "Bahrain VAT 10% Sales" template. Core charges VAT only for VAT-registered
   businesses (`core.vat_registered`). How should an unregistered business's invoice be posted?
7. Rounding: `price` is a unit price rounded to 3 decimals, so `qty x price` can differ from Core's line total by a
   few fils. Should Core send line totals instead, or accept the `core` figures as the reconciliation reference?
8. Shipping charges, refunds and cancellations (credit notes), multiple captures on one payment, booking payments and
   offline payment records are not emitted in phase A. Which event types should phase B add?
9. Marketplace orders are posted to the marketplace business's ledger (finance.md: each order counted once there).
   Should vendor allocations be posted, and to which ledger?
10. Actor attribution stays in Core. Should `ev` carry an opaque actor reference for the ERP audit trail?
