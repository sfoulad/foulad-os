# Implemented vs planned capability matrix

Legend: **Done** = implemented and tested · **Partial** = works with stated limits ·
**Interface** = documented extension point, not implemented · **Blocked** = needs external input.

| Area | Capability | Status | Notes |
| --- | --- | --- | --- |
| Repo | Genuine GitHub fork `sfoulad/foulad-os`, upstream history and licences | Done | Default branch `foulad/main` (v2.23.1 + `foulad/`) |
| Repo | Upstream sync strategy, zero upstream file changes | Done | [upstream-sync.md](upstream-sync.md) |
| Repo | CI (typecheck, unit, integration, build, seed, acceptance, Docker) | Done | foulad-ci green on GitHub Actions |
| Repo | Security scanning (gitleaks, npm audit, CodeQL, Dependabot, secret scanning + push protection) | Done | foulad-security green |
| Repo | Release tags, changelog, rollback | Done | `foulad-v0.1.0`; rollback tested on Railway |
| Railway | Separate project Foulad-OS, Amsterdam, Postgres + Redis + Medusa (shared mode) | Done | |
| Railway | Health checks, restart policy, private networking, resource caps | Done | |
| Railway | Automatic GitHub deploys | Done | Push to `foulad/main` (backend paths) deploys |
| Railway | Backups and restore | Done (alternative) | Railway backups are Pro-only, so encrypted pg_dump goes to R2 nightly; restore drill passed |
| Railway | Observability dashboard | Done | 12 panels; threshold monitors are Pro-only |
| Cloudflare | Storefront Workers, MCP gateway Worker, R2 media, R2 backups, KV, Durable Objects, rate limiting, Smart Placement | Done | |
| Cloudflare | Custom domains, Cloudflare for SaaS, WAF rules, CDN caching on own zone | Interface | Needs your approval for DNS changes |
| Cloudflare | Queues / Workflows | Interface | Reserved for outbound webhooks and social publishing |
| Tenancy | Tenants, members, roles, platform admins, tenant-owned resources via links | Done | |
| Tenancy | Isolation across Agent API, MCP, storefront, categories, promos, shipping, orders, reports, admin, devices, audit | Done | 48 live checks |
| Tenancy | Merchant operations without a web dashboard | Done | Native iOS app API (`/foulad/app`) + MCP; web merchant UI deliberately out of scope |
| Marketplace | Marketplace mode, vendors, vendor-scoped access, per-vendor order shares with commission and payout | Done | 26-check app suite live |
| Marketplace | Automated vendor payouts / split payments | Planned | Needs PSP support |
| App | Sign in with Apple / Google, sessions with refresh rotation, roles, waiting list, invitations, in-app approvals | Done (server) | Live-tested via dev sign-in; real Apple/Google sign-in needs your bundle ID and Google client ID |
| App | Push notifications (APNs) | Done (server) | Needs your APNs .p8 key |
| Tenancy | Per-merchant database or instance option | Interface | Documented topology |
| Storefront | Two branded storefronts, EN/AR + RTL, BHD, catalog, PDP, search, filter, cart, promos, checkout, accounts, order history, SEO, a11y | Done | |
| Storefront | Customer password reset, product images gallery, reviews | Planned | |
| AI | MCP gateway (OAuth 2.1, PKCE, DCR, Bearer), 35 capabilities + 2 session tools | Done | |
| AI | Scopes, roles, dry-run, idempotency, approvals, audit, redaction, rate limits, untrusted-content marking | Done | |
| AI | Claude connection instructions | Done | CLI verification pending your `claude` login |
| AI | Sign-in with Foulad ID on the MCP consent page | Planned | |
| Standards | OpenAPI 3.1 (generated) | Done | |
| Standards | ACP / UCP / A2A | Interface | Specs still moving; adapter design documented |
| Identity | Foulad ID OIDC + PKCE provider | Partial | Built and unit-tested; not tested against live Foulad ID |
| Payments | Provider architecture, per-tenant config, sandbox provider (authorize, capture, decline, pending + webhook, refund, cancel, HMAC) | Done | |
| Payments | Tap / BENEFIT / BenefitPay / MyFatoorah / APS live providers | Blocked | Merchant accounts and sandbox credentials needed |
| Devices | Device registry, auth with replay protection, per-machine channel and stock, catalog sync, vend, capture-after-dispense, failed-dispense void, telemetry, maintenance, reconciliation, audit | Done (simulated) | No real hardware |
| Mobile | Store API contracts, brand config, order history; FluxStore migration recommendation | Done (docs and APIs) | No app changes |
| Business OS | Module and capability extension contracts | Done (design) | CRM, accounting and others planned via integrations |
| Admin | Foulad OS admin page: businesses, approvals, AI credentials, audit, health | Done | |
| Admin | Medusa Admin branding (logo/theme) | Planned | Medusa 2.23 exposes limited branding hooks |
| Media | Admin uploads to R2 via S3 API | Blocked | Needs an R2 API token (S3 credentials) |
