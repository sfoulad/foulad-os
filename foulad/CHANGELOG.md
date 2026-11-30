# Sedra changelog

## Unreleased (shopper phone OTP, lane PH1)

- Shopper phone sign-in through Core (ADR 0018): `GET/POST /sedra/customer/auth/phone/{config,start,verify}`. Core sends the SMS with Identity Toolkit after atomic Postgres limits: a daily and monthly budget (default 10 a day, 300 a month), per number, IP and device, a resend cooldown and a burst circuit breaker. Numbers from BH, SA, AE, KW, QA and OM only. SMS in Arabic or English. App Check and reCAPTCHA Enterprise required.
- Production SMS stays off: it needs `SEDRA_PHONE_PRODUCTION=1`, the server key and the platform admin's activation (`/admin/sedra/shopper-phone`, default off). Availability reports `sms_not_activated` until then.
- The verified number (E.164) is the phone identity. Linking only from a recent signed-in session, no merge, recycled-number checks, audited.
- `POST /sedra/customer/auth/id-token` no longer accepts phone tokens for real numbers (`phone_flow_required`).
- New table `foulad_sms_counter` (onboarding module migration).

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
