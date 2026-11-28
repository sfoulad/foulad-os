# Tenant isolation

## What Medusa provides, and what it does not

Medusa 2.23 has one Store per instance. **Sales channels scope catalog
visibility for storefronts, but they are not a security boundary.** The Admin
API sees everything, customers and categories are global, and promotion codes
are global. Foulad OS therefore adds its own tenancy model on top, using only
supported extension points (modules, links, middlewares, routes).

## Model

- `foulad_tenant` (one row per business) owns Medusa resources through **module links**:
  sales channels, stock locations, products, product categories, customers
  (many-to-many), promotions and publishable API keys.
- Actors: `foulad_platform_admin` (human super-admins), `foulad_tenant_member`
  (user or API client → tenant → role `viewer < operator < manager < owner`),
  `foulad_api_client` (machine identities with scopes), and `foulad_device`
  (bound to exactly one tenant and its own sales channel).

## Enforcement points

| Surface | Enforcement |
| --- | --- |
| Agent API / MCP | Every call goes through `invoke()`: scope → tenant membership and role → `TenantScope.assert*` on every referenced id. Unknown and unauthorized tenants return the same `tenant_forbidden`; ids from another tenant return `not_found`, which never confirms they exist. |
| Core Admin API `/admin/*` | Restricted to platform admins by middleware. Merchant users get 403, except for the dashboard shell and the tenant-scoped `/admin/foulad/*`. |
| Storefront Store API | Publishable key → tenant sales channel (Medusa native). Foulad routes `/store/foulad/{tenant,categories,orders}` add tenant scoping where Medusa is global. |
| Checkout | Shipping options come from the tenant's own stock locations. Promotion codes are tenant-prefixed and guarded by middleware on `/store/carts/:id/promotions`. |
| Customer order history | `/store/foulad/orders` filters by the storefront's sales channels. |
| Devices | Each device has its own sales channel and stock location, so web carts can never see machine stock and vend orders reserve only machine stock. |
| Background jobs | `order.placed` subscriber links customers to the tenant derived from the order's sales channel, never from client input. |
| Reporting | Reports aggregate only tenant sales channels. Cross-business comparison silently skips unauthorized tenants. |
| Caching | Only public catalog reads are cached (isolate memory, 30 s, keyed by publishable key). Carts, customers, orders and admin responses are `no-store`. |
| Storage | Media keys are namespaced `demo/<tenant>/...` / `media/...`. The media Worker is read-only and never lists. |
| Audit | Every audit row carries `tenant_id`; merchants see only their tenants' rows. |

## Verified by tests

The acceptance suite (`tools/e2e/acceptance.mjs`) proves cross-tenant denial for
products, stock locations, orders, customers, categories, promotions, storefront
catalogs, order history, approvals, admin APIs and reports. It also runs against
the live Railway deployment; see [test-results.md](test-results.md).

## Known gaps (documented, not hidden)

- **Merchant staff UI.** Merchants can use the Foulad OS admin page and the tenant API, but not core Medusa Admin screens, which are platform-admin only. A tenant-scoped merchant dashboard is planned.
- **Customer identity is platform-global.** One email maps to one account across storefronts, similar to a shared wallet login. Order visibility is per storefront through Foulad routes. Medusa's own `/store/orders` still lists the customer's orders across brands, but only to that same customer.
- **Strong isolation for independent third-party merchants** (separate legal entities, data residency) should use **one Medusa instance + database per merchant** (Railway service + Postgres each, about $3–6 a month extra per merchant at low traffic). The tenant model and capability layer work unchanged in that topology.
