# Storefront and theme architecture

- **One codebase, one deployment per brand** (`apps/storefront`, Hono SSR on Cloudflare
  Workers). The deployment's publishable key selects the tenant; **identity, theme
  tokens, content and default locale come from the tenant record**
  (`GET /store/sedra/tenant`). A new brand needs no code change.
- **Design tokens:** `primary, accent, background, surface, text, muted`, radius,
  Latin and Arabic font, layout (`grid` | `editorial`), logo text per locale.
  Dark mode is derived and brand-tinted.
- **Bilingual:** English and Arabic (`dir="rtl"`, logical CSS, Arabic fonts, `ar-BH`
  digits), language switch, `hreflang` alternates. Product and category Arabic texts
  are stored as `metadata.title_ar` / `name_ar`.
- **Commerce:** catalog, product page, search, category filter, price sort, cart,
  tenant-only promo codes, checkout (address → shipping options → sandbox payment),
  customer registration/login, brand-scoped order history. Before the contact and address form, checkout
  reads the cart's authentication policy (`GET /store/sedra/carts/{id}/checkout-policy`) and, when sign-in is
  required (by the business, or by the strictest seller in a marketplace cart) or unavailable, shows the reason
  in English or Arabic instead of the forms ([ADR 0016](adr/0016-checkout-authentication-policy.md)).
- **SEO:** server-rendered HTML, canonical URLs, JSON-LD `Product`/`Store`, sitemap,
  robots (cart/checkout/account disallowed), Open Graph.
- **Accessibility:** semantic landmarks, skip link, labels on every field, focus
  styles, alt text, sufficient contrast tokens.
- **Security:** no client JavaScript at all (`script-src 'none'`), HttpOnly cookies,
  Origin-checked POSTs, `no-store` HTML.
- **Caching:** HTML is never shared-cached (it can contain cart and customer state).
  Public Store API reads are cached at the edge (see "Edge caching, resilience and
  measurement" below); carts, customers, orders and previews are never cached.
- **Replaceable:** any frontend (Next.js, Astro, native apps) can use the same Store
  API and Foulad store routes; nothing in the backend depends on this storefront.

Demo brands: **Foulad Store** (navy and gold, grid, English default) and **Midad Store**
(green and terracotta, editorial serif, Arabic default).

## Edge caching, resilience and measurement (AR-03 phase A, AR-12, AR-13)

Code: `apps/storefront/src/edge.ts` (cache, timings), `src/medusa.ts` (Store client), `src/edge-probe.ts` (health probe).

- **Parallel reads.** `context()` reads tenant, site, verification and the shopper's cart together. Reads that do not
  need the tenant start before it: delivery options and payment methods on the product page, categories on the
  product list and search, payment methods on cart and checkout. A per-request memo shares one read between callers
  (the cart is fetched once per page) and is cleared by any write.
- **Edge cache (Workers Cache API, per data centre, no new binding, no cost).** Only these public GET reads, and never
  with a customer token or a `preview`/`cart_id` parameter: tenant and site (60 s fresh), categories (120 s), product
  lists and product by handle (30 s), delivery options (60 s), site resolution (60 s). The cached delivery list is for
  display only: the checkout POST handlers read delivery options live (`deliveryOptionsLive()`, no cache, no stale
  copy), so an option the business just disabled is refused. After the fresh window a copy
  is served once more while it refreshes in the background (same length again), so prices and stock lag by at most
  about 60 s. A small isolate copy sits in front.
- **Cache key.** SHA-256 of: Store API base URL, path, query (sorted by name), publishable key, shopper host, base
  path (`/<address>`), requested locale (`lang` query or `fos_lang` cookie, else `default`) and currency (`default`:
  there is no shopper currency choice today; priced reads carry `region_id`). Stored under
  `https://<shopper host>/__sedra-edge/v1/<hash>`.
- **Core's directives win.** `no-store`, `no-cache`, `max-age=0`, `Set-Cookie` or any status other than 200: not
  stored. `max-age`/`s-maxage` can only shorten our TTL. `private` keeps the copy in the isolate only, unless Core adds
  the targeted field `Sedra-Edge-Cache-Control` (tenant, site and categories do: `max-age=60`). `EDGE_CACHE=0` turns
  the Cache API off.
- **Timeouts and stale fallback.** One timeout mechanism (`send`/`timeoutFor` in `medusa.ts`: 3 s reads, 10 s writes,
  20 s order completion). When a cached public read times out or Core answers 5xx, the last copy is served for up to
  6 hours (`stale-if-error`); site resolution (address or host to business) only for 15 minutes, so a removed domain
  or a suspended business is not served for hours during an outage. A 4xx is never replaced by a stale copy.
  Personalised reads never fall back; the page shows the bilingual 503 page with `Retry-After: 30`.
- **Server-Timing.** `core-<call>;dur=<ms>;desc="hit|miss|stale|stale-if-error|bypass"` per Core call, then
  `cache;desc="miss|stale|hit|none"` (miss if any call missed, else stale if any answer was stale), `core;dur=`
  (slowest call) and `total;dur=`.
- **Logs (Workers Observability).** One JSON line per request, `msg: "storefront.request"`: method, host, base,
  route shape (`/products/:p`, no handles or queries), status, ms, `colo`, `country`, Core call count and time, cache
  hits/misses/stale, and per-call name, ms, cache and status. No cookies, tokens, emails or query strings. Example
  query: filter `msg = storefront.request`, group by `colo` (BAH, DXB, RUH, ...), p50/p95 of `ms`.
- **After deploy, check `cache_hit` per host.** The Cache API is a no-op on `workers.dev`, and its behaviour on custom
  domains and on `sedra.one/<address>` (reached through a service binding) should be confirmed from the logs:
  `cache_hit` should be above zero on repeated views of the same page in one colo.
- **Not done: phase B (anonymous HTML at the edge)** needs owner approval. It would add HTML cache hits at the
  shopper's edge (no Core call and no render), but needs path locales (cookie-driven language), a `catalog_version`
  in Core for invalidation, and `Set-Cookie` stripping.

### Edge health probe (B2, inert until configured)

A cron trigger can run `runEdgeProbe` to measure public storefront and API endpoints from the Cloudflare edge (4 s
timeout, degraded above 2.5 s, down on 5xx/timeout: the same thresholds as Core's platform health). It records the
serving colo (from `cf-ray`) and keeps the latest result plus 60 runs in KV. The cron runs in whatever data centre
Cloudflare schedules it in, which is not necessarily in the Gulf: use it for availability and relative latency, and use
the request logs (`colo`) for shoppers' latency. Core or the admin reads them from
`GET /_sedra/edge-health` with `Authorization: Bearer <EDGE_HEALTH_TOKEN>`; the endpoint is 404 until configured.

To enable (owner confirmation first; see the commented block in `wrangler.jsonc`): create a KV namespace, bind it as
`EDGE_HEALTH` on one environment (the `sites` worker), set `EDGE_PROBE = "1"`, add a cron (`*/2 * * * *`) and the
secret `EDGE_HEALTH_TOKEN`. Cost on Workers Paid: none expected. A 2-minute cron is about 21,600 invocations a month;
each run makes 7 outbound probes, about 151,200 subrequests a month, of which about 108,000 (the 5 storefront and
website targets) are themselves Worker requests; plus 21,600 KV writes. All of it is inside the included 10 M requests
and 1 M KV writes. Core reading the endpoint is a
separate, later change.

## Free default website address (sedra.one/&lt;address&gt;)

Owner decision (2026-11-29): subdomains are for Sedra services (api, media, market, developers, ...), paths are for merchants.

- Every business gets `https://sedra.one/<address>` automatically when it is provisioned (existing businesses were backfilled by `migration-scripts/assign-website-addresses.ts`). The default address is the handle without hyphens (`foulad-store` -> `fouladstore`), then the handle, then `handle-2`...
- Addresses are unique (`foulad_website.address`, unique index). Rules: 3 to 40 characters, `a-z`, `0-9` and single hyphens; names in `RESERVED_ADDRESSES` (lib/foulad/website-address.ts), names starting with `sedra` or `qa-` are refused. Owners change it with `POST /sedra/app/businesses/{t}/website/address`; up to five previous addresses keep redirecting (301).
- The Sedra Marketplace keeps `market.sedra.one` and has no path address. Test businesses have addresses but are never served.
- Routing: the `sedra-site` worker (sedra.one) forwards any first path segment that is not a Sedra page to the `sedra-sites` storefront worker through a service binding (no extra hosting). The storefront resolves the address (`/sedra/sites/resolve?address=`), strips the prefix, renders, and puts the prefix back on links, form actions, redirects and cookie paths.
- HTTPS comes from the existing sedra.one certificate; no DNS records per merchant.
- Canonical URL: the primary active custom domain, else the address URL (`website_url` on `/store/sedra/tenant`). Older hosts such as foulad.sedra.one keep working and point their canonical tags there.
- Isolation on the shared origin: storefront pages run no JavaScript (CSP `script-src 'none'`), merchant content is always escaped (no raw HTML), cookies are HttpOnly and scoped to `/<address>`. Never allow merchant-supplied scripts or raw HTML on sedra.one; a merchant that needs that must use a custom domain.

## Published website rendering

The storefront renders the website the business publishes from the app (`/store/sedra/site`): home sections (hero, text, image_banner, faq, contact/locations, product_collection, booking_cta), pages at `/pages/{slug}`, header and footer navigation, social links, contact details, logo, favicon and SEO (title, description, Open Graph image). `?preview=<token>` shows the draft for one browser session (noindex, banner). Product pages offer variant choice, a gallery and one JSON-LD offer per variant. Unpublished websites fall back to the default layout.
