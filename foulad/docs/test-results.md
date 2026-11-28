# Automated test results (2026-11-28)

| Suite | Where | Result |
| --- | --- | --- |
| Backend unit (Jest): credentials, redaction, authz, rate limit, registry invariants, sandbox payments, PKCE, invite codes, vendor scoping, dev sign-in guard | local + CI | **28 / 28 passed** |
| Backend HTTP integration (Medusa test runner, throwaway DB): tenant product creation and storefront isolation, cross-tenant denial, unauthenticated rejection, sensitive-op ownership check | local | **4 / 4 passed** |
| Acceptance, black-box (48 checks): platform health, OpenAPI, authn/authz, tenant isolation, AI product/inventory management, idempotency, dry-run, approvals, storefront isolation, checkout (success/decline), promos, shipping isolation, order history scoping, fulfillment, reporting, admin isolation, refunds, audit, ATM simulator | local fresh DB; **live Railway** | **48 / 48 passed** both ([report](reports/acceptance-railway.json)) |
| App backend (26 checks): forged Apple/Google tokens rejected, dev sign-in guard, applicant/merchant/super-admin experiences, waiting list (vendor and own store), approve and reject, vendor isolation, operator-only capabilities blocked for vendors, invite codes and email invites, human-only team ops, marketplace order split and commission, vendor-scoped orders, fulfilment, reports and payouts, vendor-scoped approvals, refresh rotation and reuse revocation, logout, push registration | local; **live Railway** | **26 / 26 passed** ([report](reports/app-acceptance-railway.json)) |
| MCP (official MCP SDK client): auth required, OAuth discovery, discover/select/create/inventory/report, unauthorized rejections, sensitive approval | local; **live** | **5 / 5 passed** |
| OAuth 2.1 + PKCE connector flow: wrong credential refused, code → token → tool call (credential never exposed), single-use state | local; **live** | **3 / 3 passed** |
| Storefront (form-driven, no JS): branding, security headers, SEO, BHD/Arabic, search, register → cart → promo → checkout → account, decline, order privacy | local; **live** | **8 / 8 passed** |
| Container: build, non-root, migrations, admin served | local Docker; Railway | passed |
| Backup restore drill | production backup → R2 → decrypt → Postgres 18 | passed (4 tenants, 15 products, 4 orders, 88 audit rows) |
| Persistence across restarts | Railway: Postgres, Redis, backend restarted | passed (counts identical) |
| Rollback / roll-forward | Railway deploymentRollback | passed |
| Secret scan (gitleaks) | working tree | no committed secrets (findings only in gitignored local files) |
| Railway log review | all deployments | 0 errors; 0 HTTP 5xx; the one recurring warning was fixed |

**GitHub Actions:** `foulad-ci` (backend typecheck, unit, integration, build, seed, 48-check acceptance; both Workers; Docker build) and `foulad-security` (gitleaks, npm audit x3, CodeQL) are **green** on GitHub (2026-11-28, after the account billing lock was cleared).

## Performance (measured from Bahrain; Cloudflare BAH edge)

| Endpoint | TTFB (median of 6) |
| --- | --- |
| Storefront home / product (Worker) | 31–41 ms |
| MCP gateway health | 34 ms |
| Media image (R2 via Worker, workers.dev without CDN cache) | 176 ms |
| API direct to Railway Amsterdam | 386 ms (126 ms TCP connect) |

Railway HTTP latency during the live suite: p50 34 ms, p90 364 ms, p99 ~1 s (checkout
completion and vend creation are the heaviest workflows), on 0.5 vCPU.
