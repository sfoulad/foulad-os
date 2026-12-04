# Contract: staff-assisted bookings need an identified customer (2026-12-04)

Owner decision 2026-12-04: "For staff-assisted bookings, require an identified customer linked to the business. Do not introduce an
alternative guest checkout path through API credentials." Decision record: ADR 0019, offline amendment, point 6.

Schema changes are additive and the compat suite stays green (`tools/e2e/compat-check.mjs` records responses; the MCP tool baseline
only gains optional properties). What changes is which VALUES Core accepts. It applies to every actor on the merchant side (the Sedra
app, API credentials, AI connections and MCP), whether or not `SEDRA_CUSTOMER_AUTH_V2` is on: it is a rule about merchant-side
bookings, not a flag-gated shopper rule.

## What the app, API credentials and AI assistants must send

| Capability | Input change | Behaviour |
| --- | --- | --- |
| `bookings.hold` (`POST /sedra/app/invoke/bookings.hold`, `/sedra/agent/invoke/...`, MCP `bookings_hold`) | Adds optional `contact { name?, email?, phone? }`. `customer_id` is unchanged but now must be a customer already linked to the business. `guest` stays in the schema (deprecated). One of `customer_id` or `contact` must identify a linked customer; the schema does not enforce it (the response does, below). The old schema refinement "customer_id or guest is required" is gone, so the missing case now answers with the reason instead of a schema error. | Held for the identified customer; the booking carries `customer_id` and no guest. |
| `bookings.confirm` (MCP `bookings_confirm`) | Adds optional `customer_id`, `contact` and the deprecated `guest`. Nothing new is required for a booking that already has a linked customer. | A hold that has no customer (made before this rule) needs `customer_id` or `contact` to be confirmed; the customer is attached with a compare-and-set. A booking that already has a customer is never moved to another. |
| `bookings.reschedule`, `bookings.assign` | None. | Moving an existing booking carries its identity over unchanged (a legacy guest booking can still be moved, it creates no new guest identity). |
| Store booking routes (hold, confirm, payment, reschedule, cancel) | None. | Unchanged from the sign-in rule (`sign_in_required`). |

Identification rules (same as `orders.create`, `lib/foulad/staff-identification.ts identifyStaffContact`):

- `customer_id`: linked to this business (`TenantScope.hasCustomer`).
- `contact`: resolves only through a VERIFIED contact (a proven email, or a production-verified phone) of a customer who is already a
  customer of this business. Only a signed-in staff member may send it; an API credential or an AI connection gets 403
  `details.reason: "staff_only"` and uses `customer_id`.
- When both are sent, both must name the same customer.

## What is refused

| Input | Result |
| --- | --- |
| `guest` (any content), from any actor | 409 `conflict`, `details.reason: "customer_identification_required"` |
| No `customer_id` and no `contact` | same |
| `customer_id` unknown, or a customer of another business | same, identical body (no existence oracle) |
| `contact` with no match, an unverified or ambiguous match, a customer of another business, or neither phone nor email | same, identical body |
| `contact` from an API credential or AI connection | 403 `forbidden`, `details.reason: "staff_only"` |
| `bookings.confirm` of a hold without a linked customer and no `customer_id` / `contact` | 409 `customer_identification_required` |

The refusal body is the same for every case: `error.code: "conflict"`, `error.details: { reason: "customer_identification_required" }`,
`error.user_message: { en, ar }` ("To book for a customer, choose a customer of this business or enter the phone number or email they
signed up with. Guest bookings are not allowed." and its Arabic). `dry_run` refuses the same way.

## Impact on Sedra Apple and connected assistants

- Sedra Apple: the staff booking form must pick an existing customer of the business (`customers.list` / `customers.search`, then
  `customer_id`) or send the receipt contact as `contact`. It must stop sending `guest`. Show the `user_message` for
  `customer_identification_required`; offer no "guest" or "walk-in without an account" option. Booking for a walk-in who is not yet a
  customer is a follow-up (no customer-creation path is added here).
- MCP / API credentials: `bookings_hold` takes `customer_id` (or, for a person, `contact`). An assistant that sent `guest` now gets the
  reason above. `bookings_hold` and `bookings_confirm` gain optional `contact`; `bookings_confirm` also gains `customer_id` and `guest`.
  No existing property is removed, retyped or newly required (`tools/e2e/mcp-tools-baseline.json` gains only these optional
  properties).
- Responses: a booking's `customer` is `{ customer_id }` for every booking made from now on; the guest shape (masked name, email,
  phone, or the `has_*` flags for an AI actor) only appears on bookings made before this rule.

Reason codes: `customer_identification_required` (new), `staff_only` (existing, now also used by the bookings contact path).
