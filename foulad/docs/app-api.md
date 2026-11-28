# Foulad app API (iOS)

Base URL (development): `https://api.sedra.one/sedra/app` (the legacy `/foulad/app` path keeps working)

One app, three experiences, decided by the server from the signed-in account:

| `experience` from `GET /me` | Who | What the app shows |
| --- | --- | --- |
| `super_admin` | Emails in `FOULAD_SUPERADMIN_EMAILS` | All businesses, the seller waiting list, all approvals, create businesses and marketplaces |
| `merchant` | Members of a business (option a) or vendor seats in a marketplace (option b) | Their businesses only; vendors see only their own products, order lines and payouts |
| `applicant` | Anyone else | "Apply to sell" form, then the waiting-list status |

All responses are JSON, `Cache-Control: no-store`. Errors are always
`{ "ok": false, "status": "error", "error": { "code", "message", "details?" } }` with HTTP
401 (sign in again), 403, 404, 409, 429 or 400.

## Authentication

| Endpoint | Body | Notes |
| --- | --- | --- |
| `POST /auth/apple` | `identity_token`, `nonce` (raw), `full_name?`, `device_name?` | Pass `SHA256(nonce)` to `ASAuthorizationAppleIDRequest.nonce`; send the **raw** nonce here. `full_name` is only available on first Apple sign-in. |
| `POST /auth/google` | `id_token`, `nonce?`, `device_name?` | From GoogleSignIn-iOS `user.idToken.tokenString`. |
| `POST /auth/dev` | `secret`, `email` | Simulator and CI only. 404 unless the server has `FOULAD_DEV_AUTH_SECRET`. Never ship it in release builds. |
| `POST /auth/refresh` | `refresh_token` | Returns a **new** refresh token; the old one is dead. Reusing an old one revokes the session (theft detection). |
| `POST /auth/logout` | – | Revokes this device's session. |

Sign-in response: `{ access_token, token_type: "Bearer", expires_in: 1800, refresh_token }`.
Send `Authorization: Bearer <access_token>`; on 401, refresh once, then sign in again.

## Account

| Endpoint | Purpose |
| --- | --- |
| `GET /me` | `user`, `status` (`active`, `application_pending`, `application_rejected`, `no_access`), `experience`, `is_super_admin`, `businesses[]` (`tenant_id, handle, name, mode, role, vendor, currency_code, primary_color`), `application`, `pending_approvals`, `pending_applications` (super admin) |
| `POST /invitations/redeem` `{ code }` | Join with an invite code `SDR-XXXX-XXXX` (needed with Apple "Hide my email"; email invitations auto-accept on sign-in) |
| `POST /push/register` `{ token, environment: sandbox\|production, app_version? }` | APNs device token (hex) |
| `POST /push/unregister` `{ token }` | On sign-out |

## Seller waiting list

| Endpoint | Purpose |
| --- | --- |
| `GET /marketplaces` | Marketplaces accepting vendors (for option b) |
| `POST /applications` | `kind: own_store \| marketplace_vendor`, `marketplace` (handle, for b), `business_name`, `business_name_ar?`, `category?`, `description?`, `phone?`, `website?`, `instagram?`, `commercial_registration?` |
| `GET /applications` | My applications + how many are pending in the queue |
| `POST /applications/:id/withdraw` | Withdraw while pending |

## Business operations (merchants, vendors, super admin)

| Endpoint | Purpose |
| --- | --- |
| `GET /capabilities` | Every operation with JSON Schema input, required scope, minimum role, `vendor_aware`, `human_only`, `requires_approval`, `supports_dry_run` |
| `POST /invoke/:capability` `{ tenant, input, idempotency_key?, dry_run?, reason? }` | Run an operation as the signed-in human (same rules and audit as AI assistants). Writes need an `idempotency_key` (use a UUID per user action and reuse it on retry). |
| `GET /approvals?status=pending` | Approvals I may see (`can_decide` per item) |
| `POST /approvals/:id/decide` `{ decision: approve\|reject }` | Human decision |

Useful capabilities for app screens: `reports.daily_briefing` (home screen),
`catalog.products.search/get/create/update`, `inventory.levels.list/set`, `orders.list/get`,
`orders.fulfillment.create`, `marketplace.vendor_orders.list`, `marketplace.payouts.summary`,
`team.members.list`, `team.invitations.create/list/revoke`, `team.members.remove`,
`promotions.*`, `storefront.content.*`, `marketplace.vendors.*` (operators).
Full list with schemas: [mcp-tool-catalog.md](mcp-tool-catalog.md) (same registry).

## Super admin

| Endpoint | Purpose |
| --- | --- |
| `GET /admin/applications?status=pending` | Waiting list in queue order |
| `POST /admin/applications/:id/decide` `{ decision, note?, handle?, commission_rate? }` | Approve: own store gets a new business provisioned (sales channel, stock location, shipping, storefront key); marketplace vendor gets a vendor seat. The applicant becomes owner. |
| `POST /admin/tenants` `{ handle, name, mode: single\|marketplace, default_locale }` | Create a business or a marketplace |
| `POST /admin/tenants/:id` `{ mode?, status?, accepting_vendors? }` | Switch to marketplace, suspend, open or close vendor applications |

## Push notifications

Sent (once APNs is configured) for: approval needed (managers/owners, vendor team for
vendor approvals, super admins); new seller application (super admins); application
decided (applicant); new order (business managers/owners; each vendor for its own lines).
Payload includes `type` (`approval`, `application`, `order`) and the relevant id for deep links.

## Super-admin routes (platform administration in the app)

First-party contract: [contracts/app-admin.openapi.yaml](contracts/app-admin.openapi.yaml). Super admins only (403 otherwise).

| Route | Purpose |
| --- | --- |
| `GET /sedra/app/admin/overview?days=7\|30\|90` | Aggregated platform summary: businesses, waiting list, approvals, AI credentials, devices, 24 h operations, sales, jobs, recent activity, legacy API usage |
| `GET /sedra/app/admin/health` | Per-service probes: PostgreSQL, Redis PING, jobs, MCP, website, developer portal, storefronts (cached 30 s) |
| `POST /sedra/app/admin/backups/run` | Encrypted backup now; 409 while running or within 10 min of the last one |
| `GET /sedra/app/admin/tenants?q&status&mode&limit&cursor` | Paginated business directory |
| `POST /sedra/app/admin/tenants`, `POST …/:id` | Create; suspend/reactivate, mode, vendor applications |
| `GET /sedra/app/admin/applications`, `POST …/:id/decide` | Seller waiting list |
| `GET/POST /sedra/app/admin/api-clients`, `POST …/:id/revoke` | AI and integration credentials: list, issue (token shown once), revoke |
| `GET /sedra/app/admin/audit?status&tenant&capability&actor_type&channel&limit&cursor` | Platform-wide audit and failed/denied operations (`status=problems`), cursor pagination |

`reports.sales_summary` now also returns `refunded` and `net_revenue` (refunds attributed to the order's date).
The console routes under `/admin/foulad/*` and these app routes share one implementation (`src/lib/foulad/api-clients.ts`, `platform-health.ts`).
