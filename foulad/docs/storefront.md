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
  in English or Arabic instead of the forms ([ADR 0012](adr/0012-checkout-authentication-policy.md)).
- **SEO:** server-rendered HTML, canonical URLs, JSON-LD `Product`/`Store`, sitemap,
  robots (cart/checkout/account disallowed), Open Graph.
- **Accessibility:** semantic landmarks, skip link, labels on every field, focus
  styles, alt text, sufficient contrast tokens.
- **Security:** no client JavaScript at all (`script-src 'none'`), HttpOnly cookies,
  Origin-checked POSTs, `no-store` HTML.
- **Caching:** HTML is never shared-cached (it can contain cart and customer state).
  Public catalog API reads are cached for 30 s per isolate, keyed by brand. On a
  custom domain, the Cloudflare Cache API can cache catalog fragments; the
  workers.dev subdomain has no cache.
- **Replaceable:** any frontend (Next.js, Astro, native apps) can use the same Store
  API and Foulad store routes; nothing in the backend depends on this storefront.

Demo brands: **Foulad Store** (navy and gold, grid, English default) and **Midad Store**
(green and terracotta, editorial serif, Arabic default).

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
