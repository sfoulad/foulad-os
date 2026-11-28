# Sedra changelog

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

- Super-admin app routes: overview, per-service health, backups, paginated businesses, API credentials (list/issue/revoke), platform-wide audit with cursor pagination. Contract: `docs/contracts/app-admin.openapi.yaml`.
- `reports.sales_summary` adds `refunded` and `net_revenue`.
- Legacy `/foulad/*` responses carry `Deprecation` and `Link: rel="successor-version"` headers; usage is counted (overview `legacy_api_usage`) and logged (`[sedra-legacy]`).
- Upstream licence: `/LICENSE` and `/ENTERPRISE-LICENSE.md` kept unmodified and checksum-verified in CI; `foulad/NOTICE` added and shipped in the backend image.
- Public website sedra.one published (apex + www redirect).
