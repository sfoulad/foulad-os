# Sedra customers

## Model

A customer has one platform-wide Sedra identity. It is the Medusa `customer` record (`has_account = true`), and the customer signs in with Medusa's customer authentication (email and password today). Sedra does not keep a second identity system and does not use Foulad ID.

A business relationship is the `foulad_tenant` ↔ `customer` link. When a business records data of its own, it also has a `foulad_customer_relationship` row holding:
- notes,
- marketing consent, with its source and time,
- communication preferences,
- loyalty data (reserved).

A customer who shops at five businesses is one customer with five relationships.

Customers who are not signed in check out as guests. Each guest checkout creates a guest record (`has_account = false`). Guest records are never merged into accounts by name or email, because customer emails are not verified yet. They stay separate and are reported as "ambiguous" until a claim flow with email verification exists.

## Who sees what

| Caller | Can see |
| --- | --- |
| The customer (`/store/sedra/account*`) | Their own identity and the list of businesses they shop at, with their own orders, bookings and consents (data export). Never merchant notes. |
| A business (`/sedra/app/businesses/{t}/customers*`) | Only customers linked to it, and only its own orders, bookings, totals, notes and consent. Below the manager role, contact details are masked. A customer of another business returns 404. |
| A platform administrator (`/sedra/app/admin/customers*`) | The directory, plus per-business counts and dates. Never merchant notes or order contents. Every read is audited. |

Isolation is enforced in the queries: every business query joins through that business's links or sales channels.

## Counting

`totals.unique_registered_customers` counts accounts once. `totals.business_relationships` counts each customer once per business. Do not add the two together.

## Cross-domain sign-in

Merchant stores run on different domains, so cookies are never shared between them. To carry a session from one store to another:

1. The destination store creates a PKCE `code_verifier` and keeps it.
2. The store where the customer is signed in calls `POST /store/sedra/auth/handoff {host, code_challenge}` with the customer's token. The result is a one-time code that is valid for 120 seconds and works only for that host.
3. The destination store calls `POST /store/sedra/auth/handoff/exchange {code, code_verifier, host}` with its own publishable key. The result is a customer token for that store, and the customer is linked to that business.

Codes are single use. A code presented for a different host or business fails. Shopper accounts and merchant administration accounts (Apple or Google, via `/sedra/app`) stay separate systems.

Storefront integration is pending. The storefront worker does not yet do the redirect dance, so customers currently sign in on each store with the same credentials.

## Migration

`POST /sedra/app/admin/customers/reconcile {dry_run}` produces an audited report. With `dry_run: false` it links customers who ordered or booked at a business but have no link yet; running it again changes nothing. Nothing is merged or deleted. Customer IDs, orders and bookings stay as they are.

## Deletion

`POST /store/sedra/account/delete-request {confirm: "DELETE"}`:
- erases the name, email, phone and addresses,
- removes sign-in,
- clears merchant notes and preferences.

The customer ID, orders and bookings stay, because merchants need them for financial and tax records. Review the privacy policy and the applicable data protection rules (for example Bahrain PDPL) before commercial launch.
