# Security model

## Identities and what they can do

| Identity | Authenticates with | Can |
| --- | --- | --- |
| Platform administrator | Medusa admin session or JWT, plus a `foulad_platform_admin` row | Everything, including core Medusa Admin |
| Merchant admin / employee | Medusa admin session; tenant membership role | Tenant-scoped Foulad API and pages only |
| Customer | Medusa customer JWT (emailpass; Foulad ID planned) | Own carts, orders, account at a storefront |
| External AI assistant | Foulad API credential (`fos_ai_…`), directly or inside an OAuth grant | Capabilities in its scopes, in tenants where it has a role |
| Integration service | `fos_int_…` credential | Same model as AI, separate kind |
| Physical device | `fos_dev_…` + timestamp + single-use nonce | Device API for its own tenant and location only |
| Shopping agent (future ACP/UCP) | Store API with publishable key | Shopper capabilities only, never administration |

Machine identities can never be platform admins. Approvals can only be decided
by human users with role `manager`+, never by the requesting identity type.

## Controls

- **Secrets.** Only SHA-256 hashes of API and device secrets are stored, compared in constant time. Tokens are shown once. Production refuses to boot with default JWT/cookie secrets. Railway variables hold runtime secrets. GitHub secret scanning and push protection are on, and gitleaks runs in CI.
- **Transport.** HTTPS everywhere (Railway and Cloudflare). Postgres and Redis are reachable only on Railway's private network.
- **Input validation.** Every capability has a strict Zod schema (`additionalProperties: false`). Device and admin bodies are validated too. Storefront forms are length-limited.
- **Authorization.** Scope + tenant role checks in one pipeline, plus `TenantScope` checks on every referenced id.
- **Idempotency.** Writes require an `idempotency_key`. Replays return the stored result, and key reuse with a different payload is a 409.
- **Rate limiting.** Per actor and action class in the backend (120 reads, 30 writes, 10 sensitive per minute), per actor at the MCP edge (Cloudflare Rate Limiting), and per device.
- **Human approval.** `orders.refund`, `catalog.products.delete` and `catalog.prices.bulk_update` create approval requests with a before/after preview. They expire after 24 h. The requesting client is re-validated when a human approves.
- **Dry-run.** Every write supports `dry_run`.
- **Audit.** An append-style audit log records success, denied, failed, dry_run, pending_approval and replayed calls, with redacted input (secrets removed, emails and phones masked).
- **Prompt-injection resilience.** Business- and customer-authored text is flagged `untrusted_content`, and the MCP gateway prefixes a notice. No capability can execute instructions, SQL, shell commands or arbitrary admin actions. Sensitive effects always need a human.
- **Web security.** Storefront: strict CSP (`script-src 'none'`), `X-Frame-Options: DENY`, HttpOnly + Secure + SameSite=Lax cookies, Origin check on POST, `no-store` on HTML. MCP authorize page: CSP, no-store, frame-ancestors none, single-use state.
- **Payments.** No card data ever reaches Foulad OS. The sandbox provider only receives a scenario name. Webhook signatures are HMAC-SHA256, compared in constant time.
- **Containers.** Pinned base image, `npm ci` from the lockfile, runs as the non-root `node` user, no secrets in the image.
- **Supply chain.** Exact dependency pins, Dependabot alerts and security updates, `npm audit` (critical fails), and CodeQL on `foulad/`.
- **Backups.** Nightly logical dump, AES-256-GCM encrypted before leaving Railway, stored in private R2 with 14-day retention. The ingest Worker is write-only.

## Licensing boundary

Medusa's RBAC, OIDC-auth and audit modules are **Enterprise Edition** (see
`/ENTERPRISE-LICENSE.md`). Foulad OS does not enable, import or derive from them.
Foulad's RBAC, audit log and Foulad ID provider are independent implementations.
