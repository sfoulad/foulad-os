# Mobile applications and the FluxStore migration path

Mobile apps use the same **Medusa Store API** as the web storefronts:

| Need | API |
| --- | --- |
| Customer auth | `POST /auth/customer/emailpass` (JWT), register `/auth/customer/emailpass/register` + `POST /store/customers`; Foulad ID (OIDC + PKCE, native-app friendly) when enabled |
| Catalog | `GET /store/products?region_id=…` (publishable key selects the brand), `GET /store/foulad/categories` |
| Cart & checkout | `/store/carts`, `/line-items`, `/shipping-options`, `/payment-collections`, `/complete` |
| Orders | `GET /store/foulad/orders` (brand-scoped history) |
| Availability | `variants.inventory_quantity` (Medusa) |
| Brand config | `GET /store/foulad/tenant` (theme tokens, content, locales) |
| Notifications | Medusa notification module + subscribers (push provider to be added) |
| Deep links | Product URLs are `/<storefront>/products/<handle>`, so apps map the same handles |

Secure token handling: keep JWTs in Keychain/Keystore, never in plain storage. Use
PKCE for Foulad ID. Publishable keys are not secrets.

## FluxStore (WooCommerce) options

1. **Compatibility adapter** (a WooCommerce-REST-shaped facade over Medusa): fastest
   to ship, but it couples Foulad OS to WooCommerce's data model, needs broad
   endpoint emulation (products, variations, orders, coupons, customers, JWT plugin)
   and becomes a long-term liability.
2. **Native migration** (point the app at the Medusa Store API through a thin
   client layer): more app work once, then maintainable and feature-complete.

**Recommendation: native migration**, done per brand, with the adapter only as a
short-term bridge if an app release must ship first. No production app was modified.
