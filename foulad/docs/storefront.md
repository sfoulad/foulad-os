# Storefront and theme architecture

- **One codebase, one deployment per brand** (`apps/storefront`, Hono SSR on Cloudflare
  Workers). The deployment's publishable key selects the tenant; **identity, theme
  tokens, content and default locale come from the tenant record**
  (`GET /store/foulad/tenant`). A new brand needs no code change.
- **Design tokens:** `primary, accent, background, surface, text, muted`, radius,
  Latin and Arabic font, layout (`grid` | `editorial`), logo text per locale.
  Dark mode is derived and brand-tinted.
- **Bilingual:** English and Arabic (`dir="rtl"`, logical CSS, Arabic fonts, `ar-BH`
  digits), language switch, `hreflang` alternates. Product and category Arabic texts
  are stored as `metadata.title_ar` / `name_ar`.
- **Commerce:** catalog, product page, search, category filter, price sort, cart,
  tenant-only promo codes, checkout (address → shipping options → sandbox payment),
  customer registration/login, brand-scoped order history.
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
