# Sedra changelog

## 2026-11-30 (MCP gateway: immediate refresh and revocation)

- Fix: after #88 the first token refresh following a code exchange could fail with "Invalid refresh token" (acceptance M6), and a revocation could take up to a minute to apply (M7). Workers KV caches reads per location for 60 s and a read right after a write can keep the old value; #88's grant guard read the grant right after the OAuth library wrote it. The guard is removed. The library's grant and token records are now kept strongly consistent in one Durable Object per connection (read first, written first), so a refresh works right after the exchange and a revocation applies to the very next request.
- MCP `initialize` and `tools/list` re-check the credential with Sedra: a connection disconnected in the Sedra app is refused at once (401).
- A grant the library deletes (replayed code, revoked refresh token) releases its Sedra connection from that Durable Object, including grants issued before this change; a 404 from Core is not retried.
- Token validation and abuse controls (foulad/docs/security-standards.md): exact token shapes and signed grant user ids are checked before any lookup, so made-up tokens cost no storage request; tokens issued before keep working through a registry of existing grants; known connections are limited per connection only (existing `RATE_LIMITER` and `AUTH_RATE_LIMITER`: 120 MCP requests and 10 token-endpoint calls a minute), never per address. Lookups that find nothing are limited per connection (10 a minute), so made-up grants under a known connection id cannot throttle the real client. Security log events and daily usage alerts at 50 % and 80 % of the Durable Object, KV read and KV write allowances (signed notice to Core: `POST /sedra/agent/gateway/usage-alert`, platform administrators notified).

## 2026-11-30 (MCP consent: repeated Allow, pending connections, replace by default)

- Fix: a second tap on Allow (or a browser re-submit) no longer shows "Your session expired". The same browser session gets the first approval's outcome again (same code, no second connection) within 60 seconds; other browsers, a wrong CSRF token or a changed login binding still get `expired`.
- After Allow, web assistants see a "Connected, returning to <app>" page that continues to the registered redirect URI (meta refresh and a button, no script). Loopback and app-scheme redirects keep the direct 302.
- Core creates consent connections as pending (`activate_on_exchange`); the gateway activates them at the OAuth code exchange (`POST /sedra/agent/connect/activate`). A pending credential authenticates nowhere; one never exchanged expires after 12 minutes (job `sedra-expire-pending-ai-connections`, audited `ai.connections.pending_expired`).
- One authorization request, one connection: `idempotency_key` on `POST /sedra/app/ai/authorizations`.
- Connecting the same app again: the consent page offers "Replace the existing connection" (pre-selected) or "Add another connection" (en/ar) and always sends it (`connection_mode`); replace takes effect when the new connection activates. Core treats a request without `connection_mode` as `add` (unchanged for older callers). Deploy Core first, then the gateway.
- A grant the OAuth library deletes on its own (replayed code, revoked refresh token) releases its Sedra connection (`POST /sedra/agent/connect/release`, signed by the gateway), so no credential is left active and orphaned.
- Activation is a compare-and-set, rate-limited per credential and per signed caller IP.
- Connections list: additive `lifecycle`, `access_detail`, `permissions` (en/ar), `group_key`, `authorized_by_me`, `metadata_host`; existing keys and status values unchanged. Pending OAuth approvals are left out until the apps can show them (APL-182).

## 2026-11-30 (MCP sign-in and consent pages)

- Sign-in and consent pages in English and Arabic (`dir="rtl"`, Tajawal), from `?lang=`, the assistant's `ui_locales` or `Accept-Language`.
- Google and Apple buttons in the page language with the same size and shape; the CSP lists the locale's Apple script (`en_US` or `ar_SA`) and, on those pages only, `font-src data:` for Apple's button typeface.
- Read only switches the write permissions off on the page (CSS only); the gateway drops write scopes under read only and Core intersects again.
- Permissions grouped by category with plain-language descriptions; scope ids under "Technical details".
- Error pages explain the cause and show a random reference that is logged with the reason.
- Fix: unticking every permission on the consent page no longer grants the whole access level. The gateway asks again, and Core refuses a consent request (`intersect_scopes`) without scopes, and an empty list from any caller, with `no_scopes`.

## foulad-v0.1.0 (2026-11-28)

First deployed foundation on Medusa 2.23.1.

- Tenancy, agent governance (audit, approvals, idempotency, job heartbeats), devices, sandbox payments
- 35 governed capabilities; REST Agent API + generated OpenAPI 3.1
- Remote MCP gateway (Cloudflare Workers, OAuth 2.1)
- Multi-brand storefront foundation (EN/AR, BHD), two demo brands
- Sedra admin page (businesses, approvals, AI credentials, audit)
- Railway (Amsterdam) deployment with caps, encrypted R2 backups, observability dashboard
- Test suites: unit 21, integration 4, acceptance 48, MCP 5, OAuth 3, storefront 8

## 2026-11-28 (authentication and naming)

- Removed the unreleased Foulad ID auth provider and `FOULAD_ID_*` variables; centralized identity is postponed. Authentication per surface is documented in `docs/identity.md`.
- App sign-in now goes through a pluggable identity-provider registry; `GET /sedra/app/auth/providers` lists enabled methods.
- Public API paths now use `/sedra/...` and `/store/sedra/...`; `/foulad/...` paths remain as aliases (no client break).
- Sandbox payment provider available as `pp_sedra_sandbox`; the legacy `pp_foulad-sandbox_foulad-sandbox` stays enabled for existing data.
- MCP OAuth scope is now `sedra`.

## 2026-11-28 (platform admin in the app)

- Super-admin app routes for platform administration (documented in the private repository `sfoulad/sedra-internal-contracts`).
- `reports.sales_summary` adds `refunded` and `net_revenue`.
- Legacy `/foulad/*` responses carry `Deprecation` and `Link: rel="successor-version"` headers; usage is counted (overview `legacy_api_usage`) and logged (`[sedra-legacy]`).
- Upstream licence: `/LICENSE` and `/ENTERPRISE-LICENSE.md` kept unmodified and checksum-verified in CI; `foulad/NOTICE` added and shipped in the backend image.
- Public website sedra.one published (apex + www redirect).

## 2026-11-30 (grouped notifications, CORE-105)

- Notifications carry `severity` (info, warning, critical), `requires_action` and `action_resolved_at`. These are derived from the type in `notifyUsers`. Resolving an approval, a credential consent, a verification review or information request, or a seller application clears `requires_action`.
- Every inbox item and push carries `tenant_id`, `target {kind, id}` and `data.sender {key, display_name, role, avatar_ref}`. Pushes add `aps["thread-id"]` = `<tenant_id|account>.<specialist|general>`. A flat `data.display_name` is never sent.
- New `POST /sedra/app/notifications/unread`. Read and unread also accept the filters `tenant_id`, `specialist` and `before`, scoped to the caller. New `GET /sedra/app/notifications/summary?group_by=specialist|tenant`. The list adds the filters `requires_action`, `tenant_id` and `specialist`.
- Contract: `docs/notifications.md`. All changes are additive, so Build 12 and Build 13 are unaffected.
