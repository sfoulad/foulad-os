# Multi-brand, multi-domain storefronts

Status: design approved for implementation by slices. Slice 1 (registry model, Platform Admin read API, shared slug and routing rules, refusal of merchant subdomains) is on branch `feat/multi-domain-storefronts`. Nothing is deployed.

## 1. Owner requirements

- Platform-owned storefront domains use **path-based merchant URLs only**: `https://sedra.one/<slug>`, `https://made.bh/<slug>`.
- Merchants may also bring their **own domain** (`https://merchant-owned-domain.com`) through Cloudflare for SaaS custom hostnames.
- **No merchant subdomains on platform domains.** Every subdomain of a platform domain is reserved for platform services, infrastructure and official apps.
- A **central platform domain registry** in Platform Admin: per domain, branding, merchant eligibility, country availability, default theme, languages, participation rules and commercial requirements.
- A merchant can take part in **several storefront networks at once** with one business, inventory, product catalog, order book, customer base and finance, and configure each storefront separately where needed.
- One rendering infrastructure, one commerce engine and one identity system. Routing is domain-aware, tenants are isolated, paths are reserved, slugs are managed, canonical URLs are correct, SEO covers hreflang, per-domain sitemaps and structured data, analytics work per domain, and caching is secure.
- sedra.one is never hard-coded as the only platform domain.

## 2. Current state (verified in code, 2026-11-30)

| Area | What exists | Where |
|---|---|---|
| Free path address | Every business gets `https://sedra.one/<address>` (foulad-store = `fouladstore`, midad-store = `midadstore`). Unique `foulad_website.address`, up to five `address_aliases` that redirect with a 301. | `lib/foulad/website-address.ts`, `modules/website/models/site.ts` |
| sedra.one worker | `apps/site` (`sedra-site`) serves home, privacy, terms and support. Any other first segment that has the shape of a slug is forwarded to the `sedra-sites` worker through the `STORES` service binding. `www` redirects to the apex. | `apps/site/src/index.ts`, `apps/site/wrangler.jsonc` |
| Storefront engine | One Hono SSR codebase (`apps/storefront`). `handleAddress` resolves `/<address>` through `/sedra/sites/resolve?address=`, removes the prefix, renders, then adds the prefix back to links, forms, redirects, images and cookie paths. `HOST_ROUTING` resolves custom hosts through `?host=`. | `apps/storefront/src/address.ts`, `index.tsx` |
| Custom domains | `foulad_domain` (TXT ownership proof, then Cloudflare custom hostname plus one Workers route per hostname to `sedra-sites`). Plan feature `custom_domains`. Free allowance of 100 hostnames. | `lib/foulad/website.ts`, `lib/foulad/edge.ts` |
| Merchant subdomains (legacy) | `addDomain` accepted `<label>.sedra.one` as kind `sedra_subdomain` with no proof needed. Per-brand workers still exist at `foulad.sedra.one` and `midad.sedra.one`. `tenantOfHost` (customer sign-in handoff) maps any `<handle>.sedra.one` to that business by handle. | `lib/foulad/website.ts`, `apps/storefront/wrangler.jsonc`, `lib/foulad/customers.ts` |
| Marketplace | `market.sedra.one` is the Sedra Marketplace, a separate worker with its own publishable key. Marketplace participation adds products to another sales channel and shares stock locations, so stock is shared. | `lib/foulad/participation.ts` |
| Shared-origin safety | Storefront CSP `script-src 'none'`. Merchant content is always escaped. Cookies are HttpOnly, SameSite=Lax and have their path rewritten to `/<address>`. HTML responses are `private, no-store`. The isolate catalog cache is keyed by publishable key and path. | `apps/storefront/src/index.tsx`, `medusa.ts` |
| SEO | Canonical URL is `website_url` (primary custom domain, else the address URL). Each store has its own sitemap and robots. `hreflang` uses `?lang=`. sedra.one has no sitemap index. | `apps/storefront/src/index.tsx` |

Gaps found:
1. Merchant subdomains of sedra.one could still be added (kind `sedra_subdomain`). This broke the owner rule. **Fixed in slice 1** (section 12).
2. The reserved lists lived in two places: `RESERVED_ADDRESSES` in the backend and `SEDRA_PAGES` in the site worker. They now share `storefront-routing.ts` in the backend. The worker copy still has to be kept in step (see the slice 3 plan).
3. The storefront address cache and `/sedra/sites/resolve?address=` assume a single root host (`ROOT_HOST`). A second network needs `(domain, slug)` keys.
4. The customer handoff accepts only `sedra.one/<address>` and the legacy `<handle>.sedra.one`.
5. Shared-origin CSRF checks only compare the `Origin` header, which is the same for every store on sedra.one. Merchants cannot inject markup, so this is defence in depth, but section 7 adds a path-scope check.
6. Platform domains are not modelled. sedra.one is a constant in four places: `ROOT_HOST`, `PLATFORM_DOMAIN`, the worker `ROOT_HOST` variable and `tenantOfHost`.

## 3. Target architecture

```
                      ┌─────────────── Cloudflare (free plan) ───────────────┐
 sedra.one ─────────► │ sedra-site worker  ──(STORES binding)──┐             │
 made.bh  ──────────► │ network worker(s)* ──(STORES binding)──┤             │
 merchant.com ──────► │ custom hostname route ─────────────────┼─► sedra-sites│──► Sedra API (/sedra/sites/resolve,
                      └────────────────────────────────────────┴─────────────┘     /store/*, one commerce engine)
 * one generic "network" worker can serve every platform domain (routes per apex), reading the registry.
```

- **One storefront engine** (`sedra-sites`) renders every merchant storefront on every host. Platform-domain workers do only two things: serve the network's own pages and forward slug paths to that engine.
- **Resolution is centralized** in the backend (`/sedra/sites/resolve`), driven by the platform domain registry, custom domains and storefront memberships. Workers cache resolutions for a short time, keyed by `(host, slug)`.
- **Identity is centralized.** The customer account hub is at `<platform-domain>/account`. Stores sign customers in with the existing PKCE handoff, whose host is `<platform-domain>/<slug>` or a custom host.

## 4. Data model

### 4.1 `foulad_platform_domain` (slice 1, implemented)

| Field | Purpose |
|---|---|
| `hostname` (unique) | Apex, lowercase ASCII (punycode for IDN). |
| `status` | `planned` (registered, serves nothing), `testing` (authorized preview only), `active`, `suspended`, `retired`. |
| `is_default` | The domain used for automatic default addresses. Exactly one is the default; the registry enforces this when it reads rows. |
| `name` `{en, ar}`, `branding` | Network display name, logo and colors. |
| `countries` | ISO alpha-2 codes for merchant eligibility and shopper targeting. `null` means no restriction. |
| `languages`, `default_locale` | Storefront languages on this network. |
| `default_theme_id` | The theme a new membership starts from. |
| `membership_mode` | `automatic` (everyone gets an address), `application` (Platform Admin reviews), `invite`, `closed`. |
| `eligibility` | Required plan features, verification level (for example Sijilat), allowed business types, policy for test businesses. |
| `commercial` | Plan requirement, fees and commission, shown to merchants. Informational until billing enforces it. |
| `reserved_paths`, `reserved_prefixes` | Reserved only on this domain. They add to the global lists. |
| `seo` | Whether the network is indexable, default Open Graph image, sitemap policy. |

The built-in default (sedra.one, active, automatic) is always present, even with an empty table or before the migration runs. A registry row with the same hostname replaces it. No row is seeded: Platform Admin creates made.bh when the owner decides.

### 4.2 `foulad_storefront_membership` (slice 2, proposed)

One row per business per network.

| Field | Notes |
|---|---|
| `tenant_id`, `platform_domain_id` | Unique pair while not removed. |
| `slug`, `slug_aliases` | Unique per `(platform_domain_id, slug)` while not removed. Aliases redirect with a 301; at most 5. |
| `status` | `pending`, `active`, `suspended`, `rejected`, `removed`. Plus `requested_by`, `decided_by`, `decided_at`, `note`. |
| `content_mode` | `mirror` (same storefront as primary; canonical points to primary) or `independent` (own language, country or assortment; self-canonical). |
| `config_overrides` | JSON subset of the website config: theme id, hero, navigation, locale, SEO title and description. Validated by the same Zod schema as `foulad_website`. A null value inherits from the business's website. |
| `assortment` | `all` (default) or `subset`. |
| `sales_channel_id` | Null for `all` (the business's storefront channel is used). For `subset`, a dedicated channel (section 4.4). |
| `is_primary` | At most one per business, used for canonical URLs when there is no primary custom domain. |

Migration: each `foulad_website.address` becomes an active membership on the default domain with the same slug and `content_mode=mirror`. `foulad_website.address` stays as a compatibility mirror (dual-written) until Sedra Apple stops reading it.

### 4.3 Reserved slugs and paths (slice 1, implemented)

- `GLOBAL_RESERVED_PATHS` holds today's list plus network pages: `explore`, `search`, `categories`, `products`, `brands`, `deals`, `feed`, `sitemaps`, `network`, `directory`, `app-store`, `lang`, `locale` and similar. The new words were checked against the local database copy; before deploying, run a read-only query on production to confirm no address uses one.
- `GLOBAL_RESERVED_PREFIXES` are `sedra`, `qa-` and `xn--`. The `xn--` prefix blocks punycode look-alike slugs.
- Slug shape: 3 to 40 characters, `a-z`, `0-9` and single hyphens, starting and ending with a letter or digit.
- Per-domain `reserved_paths` and `reserved_prefixes` add to these lists. For example, `made.bh` could reserve `made*` and `souq`.
- Every subdomain of a platform domain is reserved. `PLATFORM_SERVICE_LABELS` only names the labels in use, for documentation.

### 4.4 Sales channels: one per membership?

Recommendation: **no channel by default; a channel only when the assortment differs.**

- With `assortment=all`, a membership uses the business's own storefront sales channel and publishable key. The catalog, stock, prices, orders and customers are the same. Each order records which storefront it came from in `order.metadata.sedra_storefront = { platform_domain, membership_id, host }` (set at cart creation from the resolved route). Analytics and reports split by that field.
- With `assortment=subset`, Sedra creates a dedicated sales channel and its own publishable key, links only the selected products and links the business's stock locations (the same pattern as `participation.ts`). Stock is shared, and Medusa reservations prevent overselling across channels.
- Why not always one channel per membership: every channel multiplies publishable keys, product links and admin noise, and Medusa availability is per channel, so a product added to the business would also have to be added to N channels. That is a source of drift.
- The Sedra Marketplace (`market.sedra.one`) stays a separate tenant with its own participation model. It is not a platform domain membership.

## 5. Routing and resolution

```
request(host, path)
 └─ normalizeHost (lowercase, no port or trailing dot, IDN → punycode; invalid → 400)
 └─ platformDomainOf(host, registry)
     ├─ apex of a platform domain
     │    ├─ status not active/testing → 404 (network unavailable)
     │    ├─ first segment empty, reserved (global ∪ domain) or not slug-shaped → platform page (network worker)
     │    └─ slug → resolve (domain, slug) → membership → tenant
     │          ├─ alias or mixed case → 301 to https://<domain>/<slug><rest>
     │          ├─ membership not active, tenant not active, or test business without preview token → 404
     │          ├─ domain status testing → only with a valid preview token
     │          └─ render with BASE_PATH=/<slug>, publishable key and channel of the membership, merged config
     ├─ subdomain of a platform domain → www: 301 to apex; anything else: platform service, never a merchant
     └─ anything else → custom domain → foulad_domain (verified, provisioning or active) → tenant
```

Implemented as the pure `routeRequest()` in `lib/foulad/storefront-routing.ts`. It never decides a tenant, and the backend stays the only authority. The resolve API grows additively: `GET /sedra/sites/resolve?domain=made.bh&address=<slug>` (when `domain` is absent, the default domain is used, as today). The response adds `platform_domain`, `membership_id`, `base_path`, `canonical_url`, `alternates[]` and `languages`.

## 6. Caching

- Cache key: `sf:v1|<host>|<base path or ->|<inner path>|<locale>[|allow-listed query]` (`storefrontCacheKey`). Host, base path and locale are mandatory. Only `page`, `sort`, `category` and `q` are kept, in sorted order. Tracking parameters never split or poison the cache.
- Shared caching only for anonymous `GET`/`HEAD` requests with no `fos_*`, `sedra_*`, `__Secure-sedra*` or `__Host-sedra*` cookie and no `preview` parameter (`sharedCacheAllowed`). HTML stays `private, no-store` until a cached-HTML slice is approved. When it is enabled, cached responses must strip `Set-Cookie` and must vary only by the key above.
- Worker resolution caches are keyed by `host|slug` (today `address.ts` uses the bare address, which has to change before a second network goes live) and last 60 s. Negative results are cached for 60 s as well, and `invalidate` is called on slug change.
- The isolate catalog cache is already keyed by publishable key. Subset memberships have their own key, so they stay separate.

## 7. Security on shared origins

Every platform domain is a **shared origin**. All stores on sedra.one share `https://sedra.one`, and the same holds for made.bh. These rules are non-negotiable:

1. No merchant JavaScript, raw HTML, SVG uploads or iframes on a platform domain. CSP `script-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`. Merchant media is served from `media.sedra.one`, never from the storefront origin. A merchant that needs custom code uses its own domain.
2. Cookies: host-only (never a `Domain=` attribute, so they never reach `*.sedra.one` services), `Secure`, `HttpOnly`, `SameSite=Lax`, and `Path=/<slug>`. Path matching stops at `/`, so `/shop` never receives `/shop-2` cookies. `__Host-` cannot be used with a path, so store cookies use `__Secure-` when they are renamed.
3. CSRF: keep the `Origin` check, and on shared origins also require that `Referer`, when present, starts with `https://<domain>/<slug>/`, and refuse `Sec-Fetch-Site: cross-site`. This blocks one store's page from posting into another store on the same origin.
4. No service workers, `localStorage` or `Clear-Site-Data` on shared origins: there is no JavaScript at all. `Clear-Site-Data` would wipe other stores' cookies.
5. Customer sessions are per store (path cookie). The central account hub on `/<platform-domain>/account` uses the PKCE handoff. Handoff hosts are `<platform-domain>/<slug>` (registry driven) or verified custom hosts. The legacy `<handle>.sedra.one` mapping in `tenantOfHost` is removed after migration.
6. Tenant isolation: every store API call carries only the membership's publishable key, so cross-tenant reads stay impossible at the engine (existing `TenantScope`). Test businesses are never served publicly on any network.
7. Subdomain takeover: merchants cannot create platform subdomains (enforced in `addDomain`). Platform service DNS records are managed only by infrastructure.

## 8. SEO and canonical rules

- Each business has **one primary URL**, in this order: active primary custom domain, then the membership marked primary, then the membership on the default domain, then the first active membership (`canonicalPlan`).
- `mirror` memberships and secondary custom domains declare the primary as canonical (`<link rel=canonical>` and JSON-LD `url`) and are left out of their network's sitemap. This avoids duplicate content while the pages still work for shoppers on that network.
- `independent` memberships (different language, country or assortment) are self-canonical and appear in their network's sitemap. When they are language or region variants of the primary, they are cross-linked with `hreflang`.
- `hreflang` lists each supported locale plus `x-default` (`hreflangAlternates`). Today the locale is selected with `?lang=`. Path locales (`/<slug>/ar/...`) are a later SEO improvement; `ar` and `en` are already reserved as first segments.
- Sitemaps: `https://<platform-domain>/sitemap.xml` is a sitemap index of the network's own pages plus `/<slug>/sitemap.xml` for every self-canonical active membership. Custom domains keep `/sitemap.xml`. `robots.txt` is per host and disallows `/*/cart`, `/*/checkout` and `/*/account` on platform domains.
- Structured data: `Organization` (the network) on network pages. `Store` and `Product` with `url` set to the canonical URL, and `sameAs` listing the business's other presences.
- `testing` networks and preview sessions always send `noindex`.

## 9. Analytics

- Dimensions on every storefront event and order: `platform_domain`, `membership_id`, `host`, `tenant_id`, `locale`, `sales_channel_id`. The order dimension comes from `metadata.sedra_storefront`.
- Platform Admin sees totals per network. A merchant sees totals per membership for its own business only, using the existing tenant-scoped reports and grouping by the metadata field.
- No third-party trackers on shared origins. Page views are counted server-side in the worker (aggregate counters with no personal data), only once the owner picks a free option. Test businesses are excluded, as they are today (`testBusinessSql`).

## 10. Admin, API and MCP contracts (additive)

| Surface | Contract | Slice |
|---|---|---|
| `GET /sedra/app/admin/platform-domains` | Registry plus global rules (`merchant_urls: "path"`, `merchant_subdomains: false`, reserved lists). Platform admins only. | 1 (done) |
| `GET /sedra/app/admin/platform-domains/slug-check?hostname=&slug=` | Validation against global and domain rules. | 1 (done) |
| `POST/PATCH /sedra/app/admin/platform-domains[/{id}]` | Create or update a registry row; status changes audited (`admin-audit`). | 2 |
| `GET /sedra/app/businesses/{t}/storefronts` | The business's memberships, primary URL and canonical plan. | 2 |
| `POST /sedra/app/businesses/{t}/storefronts` `{platform_domain, slug}` | Join a network: automatic, or pending for `application`. Owner only. Checks eligibility and plan. | 2 |
| `POST .../storefronts/{id}/slug`, `/primary`, `/leave`, `PATCH .../config` | Slug change (with aliases), primary choice, leave, overrides. | 2 |
| `POST /sedra/app/admin/storefronts/{id}/decide` | Approve or reject applications. | 2 |
| `GET /sedra/sites/resolve?domain=&address=` | Additive `domain` parameter and new response fields. | 3 |
| MCP | `storefronts.list`, `storefronts.join` (`humanApproval` when the network charges a fee), `storefronts.update_config`, `storefronts.change_slug` (dry run). Registry is read-only to merchants (`platform_domains.list`, public fields). | 2 |
| App Store (parallel design) | A network can be listed as an installable "channel app". Installing one calls `storefronts.join`. The registry's `commercial` field is the price source. No dependency in either direction until the App Store contract lands. | later |

Existing fields are never renamed. `website_url` stays the primary URL, and `address` stays the default-domain slug.

## 11. Sedra Apple requirements

1. **Behaviour change (slice 1):** `POST /sedra/app/businesses/{t}/domains` with a hostname under sedra.one (or any platform domain) now returns **409** `error.details.reason = "platform_subdomain_reserved"`, or **400** `platform_domain` for the apex. The app must hide any "free sedra.one subdomain" option and say: "Your free address is sedra.one/<address>; add a domain you own for a custom hostname." Existing legacy `sedra_subdomain` rows still list and work.
2. Platform Admin screen "Storefront networks": read `GET /sedra/app/admin/platform-domains`. Show hostname, status, default flag, membership mode, languages and countries, plus a slug checker (slug-check). The list is read-only until slice 2.
3. Slice 2: a "Storefronts" section in website settings, with one card per network (URL, status, primary, mirror or independent), join and leave, slug change and per-network overrides. Decode new fields as optional.
4. Order detail: show `metadata.sedra_storefront.platform_domain` as the sales source when present.

## 12. Implemented in slice 1

- Model `foulad_platform_domain` (website module) and migration `Migration20261129205943` (generated, applied on a cloned database only).
- `lib/foulad/storefront-routing.ts` (pure): slug rules, host normalization, `platformDomainOf`, `routeRequest`, `storefrontCacheKey`, `sharedCacheAllowed`, `canonicalPlan`, `canonicalUrl` and `hreflangAlternates`.
- `lib/foulad/platform-domains.ts`: registry with the built-in default, admin view, slug check, and `merchantHostnameProblem`.
- `website-address.ts` uses the shared slug rules. Messages are unchanged and the reserved list gained network words.
- `addDomain` refuses platform domains and their subdomains. It now creates only custom domains, which need the `custom_domains` plan feature. The MCP `domains.add` description and the `app-acceptance` e2e expectation were updated to match.
- Routes `GET /foulad|sedra/app/admin/platform-domains` and `.../slug-check` (platform admin only).
- Tests: `storefront-routing.unit.spec.ts` (21 tests) and the full unit suite (193 tests). A smoke test on a private backend (port 9470, cloned database) checked: 200 for admin, 403 for non-admins, 401 anonymous, 409 for `*.sedra.one` and `*.made.bh` (made.bh added as a registry row on the clone), 400 for the apex, custom domains still accepted, and `fouladstore` still resolving.

## 13. Migration from today

1. Slice 1 (this branch): stop new merchant subdomains. Deploy only after Sedra Apple is told about the 409.
2. Slice 2: memberships table. Backfill one membership per `foulad_website.address` on sedra.one. Dual-write `address`.
3. Slice 3: resolve API `domain` parameter. Change the worker caches to `host|slug`. The site worker reads reserved paths from `GET /sedra/sites/platform` (public, cached), or from a generated constant that CI checks against the backend list.
4. Legacy hosts: `foulad.sedra.one` and `midad.sedra.one` redirect with a 301 to `sedra.one/fouladstore` and `sedra.one/midadstore` (a worker change; no DNS change needed). The workers retire after 30 days without traffic. Existing `sedra_subdomain` rows (production should have none except removed QA rows; verify with a read-only query) are deprovisioned. The `<handle>.sedra.one` branch is then removed from `tenantOfHost`.
5. made.bh: Platform Admin creates the row as `planned`. When the owner confirms the domain is owned and its zone is on the Sedra Cloudflare account, the row moves to `testing` and then `active`, and a worker route is added. No domain purchase or DNS change happens in this work.

## 14. Test strategy

- Unit (pure): slug, host, route, cache-key, canonical and hreflang vectors (done). The same vectors are exported as JSON for the worker tests so both sides agree.
- Unit (registry): fallback, merge and default uniqueness, subdomain refusal (done).
- Integration (cloned database): membership uniqueness, slug race, alias redirect, eligibility and plan, application flow, test-business isolation.
- Worker tests (`apps/storefront/test`): two networks with the same slug render different tenants. Cookie paths are scoped. `Set-Cookie` never appears on a cacheable response. A cross-store POST on the same origin is refused.
- e2e: `app-acceptance` (updated), and a new `storefront-networks-acceptance.mjs` limited to QA businesses.

## 15. Acceptance criteria

- A merchant can never obtain any subdomain of any platform domain (API and MCP).
- `https://<network>/<slug>` resolves only to an active membership of an active, non-test business on an active network. Reserved paths never resolve to a merchant.
- The same slug on two networks can belong to two different businesses without collision in routing, caches or cookies.
- Exactly one canonical URL per page. Mirrors never appear in sitemaps.
- No shared cache entry is ever served across tenants, hosts or locales. Personalized responses are never shared-cached.
- Platform Admin can see, and later edit, every network's settings. Merchants see only their own memberships.
- Existing URLs (`sedra.one/fouladstore`, `sedra.one/midadstore`, `market.sedra.one`, custom domains) keep working throughout the migration.

## 16. Priorities

1. Slice 1: registry and subdomain refusal (done on this branch).
2. Memberships plus backfill, and merchant and admin APIs (read before write).
3. Resolve API `domain` parameter, `host|slug` worker caches, shared reserved list, path-scope CSRF.
4. SEO: sitemap index per network, canonical plan in the storefront, structured data `sameAs`.
5. Analytics dimension on orders and per-network reports.
6. made.bh activation (owner gated), then App Store channel-app integration.

## 17. Owner decisions needed

1. Approve announcing the 409 for platform subdomains to Sedra Apple, and deploying slice 1 after that announcement.
2. Default sales channel policy: shared channel plus order metadata (recommended), or one channel per membership always.
3. Default content mode for a second network: `mirror` with canonical pointing to the primary (recommended), or `independent`.
4. made.bh: confirm ownership and that its zone will live on the Sedra Cloudflare account (free plan). Choose membership mode (`application` suggested), countries (BH), languages (ar, en) and any commercial terms.
5. Retire `foulad.sedra.one` and `midad.sedra.one` with 301 redirects to the path addresses.
6. Whether merchants may choose a different slug per network, or must keep one slug everywhere (recommended: different slugs allowed, default the same).
7. Analytics: allow a free, privacy-preserving server-side page-view counter, or orders-only analytics for now.
