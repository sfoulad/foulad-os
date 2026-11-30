# Sedra changelog

## Unreleased (shopper phone OTP, lane PH1)

- Shopper phone sign-in through Core (ADR 0018): `GET/POST /sedra/customer/auth/phone/{config,start,verify}` and the web page `sedra.one/account/signin/phone` (the only page with scripts, nonce CSP).
- Core sends the SMS with Identity Toolkit (server key in `X-Goog-Api-Key`) after:
  - atomic Postgres limits: one global daily and monthly budget (default 10 and 300), per number, per verified IP or one shared unattributed bucket, a resend cooldown, and a sliding burst circuit breaker counting confirmed sends only;
  - its own reCAPTCHA Enterprise assessment.
- Numbers from BH, SA, AE, KW, QA and OM only. SMS in Arabic or English. App Check required (web and iOS app ids).
- Production SMS stays off: it needs `SEDRA_PHONE_PRODUCTION=1`, the server and reCAPTCHA keys, and the platform admin's activation (`/admin/sedra/shopper-phone`, default off).
- The verified number (E.164) is the phone identity.
  - Linking only from a recent signed-in session, with no merge.
  - A dormant number (90 days) never enters an existing account; only a new account is offered.
- Phone sessions see only data created since they signed in and need a step-up (`POST /sedra/customer/account/step-up`) for account changes (403 `step_up_required`).
- A method added from a phone session keeps a permanent anchor: later sign-ins, refreshes and store handoffs with it never show older data.
- Deletion and export need a sign-in in the last 10 minutes.
- Customer tokens carry `auth_time` and `sedra_amr`; `/auth/token/refresh` keeps them.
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
