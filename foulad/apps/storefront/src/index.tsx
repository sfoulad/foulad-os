import { Hono } from "hono"
import type { Context } from "hono"
import type { FC } from "hono/jsx"
import { getCookie, setCookie, deleteCookie } from "hono/cookie"
import { secureHeaders } from "hono/secure-headers"
import { Store, StoreApiError, resolveSite, type Env, type KeyHints } from "./medusa"
import { Obs, isPrivatePage, routeOf } from "./edge"
import { readEdgeHealth, runEdgeProbe, sameSecret } from "./edge-probe"
import { handleAddress } from "./address"
import { t, loc, money, fmt, type Locale } from "./i18n"
import { Layout, ProductCard, Totals, variantPrice, type Ctx } from "./views"
import { Pic, Sections, collectionsOf, localizedName, tx } from "./site"
import { resolveRender } from "./theme"
import { CampaignSlot, SectionsWithCampaign, featuredQuery, inStock, liveCampaign, type Campaign } from "./campaign"
import { setCatalogImageSizes } from "./image-sizes"
import { storeAccountRoutes, addressLine } from "./account"
import { safeLocalPath } from "./safe-path"
import { checkoutNotice } from "./checkout-notice"
import { cartTotalsNote } from "./totals"

type C = Context<{ Bindings: Env }>
const app = new Hono<{ Bindings: Env }>()

const COOKIE = { httpOnly: true, secure: true, sameSite: "Lax" as const, path: "/" }

// Multi-business sites worker: pick the business from the hostname (verified domains only).
const hostCache = new Map<string, { at: number; key: string | null }>()
app.use("*", async (c, next) => {
  if (c.env.HOST_ROUTING !== "1" || c.env.BASE_PATH) return next()
  const host = new URL(c.req.url).hostname.toLowerCase()
  let hit = hostCache.get(host)
  if (!hit || Date.now() - hit.at > 60_000) {
    const j: any = await resolveSite(c.env, { host }, { host, base: "", locale: "default", currency: "default" })
    hit = { at: Date.now(), key: j?.publishable_key ?? null }
    if (hostCache.size > 1000) hostCache.clear()
    hostCache.set(host, hit)
  }
  if (!hit.key) return c.text("This website is not connected to Sedra.", 404, { "cache-control": "no-store" })
  c.env = { ...c.env, PUBLISHABLE_KEY: hit.key }
  return next()
})

app.use("*", secureHeaders({ xFrameOptions: "DENY", referrerPolicy: "strict-origin-when-cross-origin", contentSecurityPolicy: { defaultSrc: ["'self'"], imgSrc: ["'self'", "https:", "data:"], styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"], fontSrc: ["https://fonts.gstatic.com"], scriptSrc: ["'none'"], formAction: ["'self'"], frameAncestors: ["'none'"], baseUri: ["'self'"] } }))

// CSRF: state-changing requests must come from our own origin (plus SameSite=Lax cookies).
app.use("*", async (c, next) => {
  if (c.req.method === "POST") {
    const origin = c.req.header("origin")
    if (origin && origin !== new URL(c.req.url).origin) return c.text("Cross-site request blocked", 403)
  }
  await next()
  // Pages may include cart/customer state: never cache HTML at any shared cache.
  if (!c.res.headers.has("cache-control")) c.res.headers.set("cache-control", "private, no-store")
})

/** Inputs that scope public cache keys for this request: host, base path, requested locale and currency. */
function keyHints(c: C): KeyHints {
  const qLang = c.req.query("lang")
  const cLang = getCookie(c, "fos_lang")
  const locale = qLang === "ar" || qLang === "en" ? qLang : cLang === "ar" || cLang === "en" ? cLang : "default"
  // No shopper currency choice exists today (the region, and so the currency, is in the query of priced reads).
  // If one is added, it must be set here so it becomes part of every public cache key.
  return { host: new URL(c.req.url).hostname.toLowerCase(), base: c.env.BASE_PATH ?? "", locale, currency: "default" }
}

/** One Store client per request, so independent reads can start before context() and share its per-request memo. */
const stores = new WeakMap<object, Store>()
function storeOf(c: C) {
  let s = stores.get(c)
  if (!s) {
    s = new Store(c.env, getCookie(c, "fos_ct"))
    s.hints = keyHints(c)
    // Cart, checkout, account and order pages, and every POST, read everything live (tenant policy included).
    s.live = c.req.method !== "GET" || isPrivatePage(c.req.path)
    stores.set(c, s)
  }
  return s
}

async function context(c: C) {
  const store = storeOf(c)
  // Preview links (?preview=<token>) from the Sedra app show the unpublished draft for this browser session.
  const qPreview = c.req.query("preview")
  if (qPreview && /^[A-Za-z0-9_-]{10,200}$/.test(qPreview)) setCookie(c, "fos_preview", qPreview, { ...COOKIE, maxAge: 60 * 60 })
  const previewToken = qPreview ?? getCookie(c, "fos_preview")
  // Campaign preview links (?campaign_preview=<token>) show one campaign's overlay, whatever its dates, for an hour.
  const qCampaign = c.req.query("campaign_preview")
  if (qCampaign && /^cp_[A-Za-z0-9_-]{10,200}$/.test(qCampaign)) setCookie(c, "fos_cpreview", qCampaign, { ...COOKIE, maxAge: 60 * 60 })
  const campaignToken = (qCampaign && /^cp_[A-Za-z0-9_-]{10,200}$/.test(qCampaign) ? qCampaign : undefined) ?? getCookie(c, "fos_cpreview")
  // Tenant, site and the shopper's cart are independent: one round trip instead of two.
  const cartId = getCookie(c, "fos_cart")
  const CART_FAILED = Symbol("cart")
  const [tenant, site, cart] = await Promise.all([store.tenant(), store.site(previewToken, campaignToken), cartId ? store.cart(cartId).catch(() => CART_FAILED) : null])
  const qLang = c.req.query("lang")
  const locale: Locale = (qLang === "ar" || qLang === "en" ? qLang : (getCookie(c, "fos_lang") as Locale)) || tenant.default_locale || "en"
  let cartCount = 0
  if (cart === CART_FAILED) deleteCookie(c, "fos_cart", { path: "/" })
  else if (cart) cartCount = ((cart as any).items ?? []).reduce((s: number, i: any) => s + Number(i.quantity), 0)
  const url = new URL(c.req.url)
  const ctx: Ctx = { tenant, locale, t: t(locale), path: url.pathname + url.search, cartCount, loggedIn: !!getCookie(c, "fos_ct"), origin: siteOrigin(c, tenant), site: site?.config ?? null, preview: site?.mode === "preview", render: resolveRender(tenant, site), ...(campaignToken && site?.campaign ? { campaignPreview: true } : {}) }
  return { store, ctx }
}

/** Canonical public base for links in SEO tags and the sitemap: the business's website URL, else where we are served. */
function siteOrigin(c: C, tenant: any) {
  return String(tenant?.website_url ?? new URL(c.req.url).origin + (c.env.BASE_PATH ?? "")).replace(/\/$/, "")
}

/**
 * Sandbox (test) payment methods are offered on test businesses only. A real business never takes a sandbox payment,
 * not even in a preview session: the backend leaves sandbox methods out of its payment-provider list and refuses a
 * sandbox payment session on its carts (sandbox_not_available_for_real_business), so this is the matching UX.
 */
const sandboxCheckout = (ctx: Ctx) => ctx.tenant.is_test_business === true

async function ensureCart(c: C, store: Store, regionId: string) {
  const id = getCookie(c, "fos_cart")
  if (id) {
    try {
      return await store.cart(id)
    } catch {}
  }
  const cart = await store.createCart(regionId)
  setCookie(c, "fos_cart", cart.id, { ...COOKIE, maxAge: 60 * 60 * 24 * 14 })
  return cart
}

const errorPage = (c: C, ctx: Ctx, msg: string, status = 500) => c.html(<Layout ctx={ctx} title={ctx.tenant.name}><div class="alert">{msg}</div><a class="btn ghost" href="/">{ctx.t.continue_shopping}</a></Layout>, status as any)

app.get("/lang/:l", (c) => {
  const l = c.req.param("l") === "ar" ? "ar" : "en"
  setCookie(c, "fos_lang", l, { ...COOKIE, httpOnly: false, maxAge: 60 * 60 * 24 * 365 })
  const next = safeLocalPath(c.req.query("next"), new URL(c.req.url).origin)
  return c.redirect(next.replace(/([?&])lang=(en|ar)&?/, "$1"))
})

/** Fetches the products each product_collection section shows. */
async function sectionProducts(store: Store, ctx: Ctx, sections: any[]) {
  const out: Record<number, any[]> = {}
  await Promise.all(collectionsOf(sections).map(async (s) => {
    const r = await store.products(ctx.tenant.region_id, { category_id: s.category_id, ids: s.product_ids, limit: s.limit, order: s.product_ids?.length ? undefined : "-created_at" })
    out[s.i] = r.products ?? []
  }))
  return out
}

/** The live campaign (home page only) and its featured products; never fails the page. */
async function campaignOf(store: Store, ctx: Ctx): Promise<{ c: Campaign; products: any[] } | null> {
  const cmp = liveCampaign(ctx.render?.campaign as Campaign | null, Date.now(), ctx.campaignPreview)
  if (!cmp) return null
  const q = featuredQuery(cmp)
  const products = q ? await store.products(ctx.tenant.region_id, q).then((r: any) => inStock(r.products ?? []), () => []) : []
  return { c: cmp, products }
}

const sitePage = async (c: C, store: Store, ctx: Ctx, page: { title?: any; sections: any[]; seo?: any }, isHome: boolean) => {
  const [products, categories, cmp] = await Promise.all([sectionProducts(store, ctx, page.sections), page.sections.some((x: any) => x.type === "category_grid") ? store.categories().catch(() => []) : Promise.resolve([]), isHome ? campaignOf(store, ctx) : Promise.resolve(null)])
  const s = ctx.site
  const seoTitle = tx(ctx.locale, page.seo?.title) || (isHome ? tx(ctx.locale, s.seo?.title) : "") || (isHome ? localizedName(ctx) : `${tx(ctx.locale, page.title)} · ${localizedName(ctx)}`)
  const desc = tx(ctx.locale, page.seo?.description) || tx(ctx.locale, s.seo?.description) || undefined
  const jsonLd = isHome ? { "@context": "https://schema.org", "@type": "Store", name: localizedName(ctx), url: ctx.origin, ...(s.branding?.logo_url ? { logo: s.branding.logo_url } : {}), ...(s.contact?.phone ? { telephone: s.contact.phone } : {}), ...(s.contact?.email ? { email: s.contact.email } : {}), currenciesAccepted: String(ctx.tenant.currency_code ?? "bhd").toUpperCase(), sameAs: (s.social ?? []).map((x: any) => x.url) } : undefined
  return c.html(
    <Layout ctx={ctx} title={seoTitle} description={desc} jsonLd={jsonLd}>
      {!isHome ? <h1>{tx(ctx.locale, page.title)}</h1> : null}
      {cmp ? <SectionsWithCampaign ctx={ctx} sections={page.sections} products={products} categories={categories} slot={<CampaignSlot ctx={ctx} c={cmp.c} products={cmp.products} />} /> : <Sections ctx={ctx} sections={page.sections} products={products} categories={categories} />}
    </Layout>
  )
}

app.get("/pages/:slug", async (c) => {
  const { store, ctx } = await context(c)
  const page = (ctx.site?.pages ?? []).find((p: any) => p.slug === c.req.param("slug"))
  if (!page) return errorPage(c, ctx, "404", 404)
  return sitePage(c, store, ctx, page, false)
})

app.get("/", async (c) => {
  const { store, ctx } = await context(c)
  if (ctx.site?.home?.sections?.length) return sitePage(c, store, ctx, ctx.site.home, true)
  const [cats, prods, cmp] = await Promise.all([store.categories(), store.products(ctx.tenant.region_id, { limit: 8, order: "-created_at" }), campaignOf(store, ctx)])
  const tn = ctx.tenant
  return c.html(
    <Layout ctx={ctx} title={tn.name} description={tn.content?.seo_description?.[ctx.locale]} jsonLd={{ "@context": "https://schema.org", "@type": "Store", name: tn.name, url: ctx.origin, currenciesAccepted: "BHD", areaServed: "BH" }}>
      <section class="hero">
        <h1>{tn.content?.hero_title?.[ctx.locale] ?? tn.name}</h1>
        {tn.content?.hero_subtitle?.[ctx.locale] ? <p>{tn.content.hero_subtitle[ctx.locale]}</p> : null}
      </section>
      {cmp ? <CampaignSlot ctx={ctx} c={cmp.c} products={cmp.products} /> : null}
      <nav class="chips" aria-label={ctx.t.categories}>
        {cats.map((k: any) => <a class="chip" href={`/products?category=${k.id}`}>{loc(ctx.locale, k.name, k.name_ar)}</a>)}
      </nav>
      <h2>{ctx.t.featured}</h2>
      <div class="grid">{prods.products.map((p: any) => <ProductCard p={p} ctx={ctx} />)}</div>
    </Layout>
  )
})

app.get("/products", async (c) => {
  // Independent of the tenant: starts with context(). Caught here so a failure is never an unhandled rejection
  // while context() is awaited; the page then shows no category chips, as /search does.
  const catsP = storeOf(c).categories().catch(() => [] as any[])
  const { store, ctx } = await context(c)
  const q = (c.req.query("q") ?? "").slice(0, 100)
  const category = c.req.query("category") ?? ""
  const sort = c.req.query("sort") ?? "newest"
  if (q.trim()) setCookie(c, "fos_recent", [q.trim().replace(/\|/g, " ").slice(0, 40), ...(getCookie(c, "fos_recent") ?? "").split("|").filter((x) => x && x !== q.trim())].slice(0, 6).join("|"), { ...COOKIE, maxAge: 60 * 60 * 24 * 90 })
  const [cats, res] = await Promise.all([catsP, store.products(ctx.tenant.region_id, { q: q || undefined, category_id: category || undefined, limit: 48 })])
  let products = res.products
  // Calculated prices are region-specific, so price sorting happens after retrieval.
  if (sort !== "newest") products = [...products].sort((a: any, b: any) => (variantPrice(a).amount ?? 0) - (variantPrice(b).amount ?? 0))
  if (sort === "price_high") products.reverse()
  const qs = (extra: Record<string, string>) => "/products?" + new URLSearchParams({ ...(q ? { q } : {}), ...(category ? { category } : {}), ...(sort !== "newest" ? { sort } : {}), ...extra }).toString()
  return c.html(
    <Layout ctx={ctx} title={`${ctx.t.shop} · ${ctx.tenant.name}`} description={ctx.tenant.content?.seo_description?.[ctx.locale]}>
      <section class="hero"><h1>{q ? `“${q}”` : ctx.t.shop}</h1><p>{fmt(ctx.t.results, res.count ?? products.length)}</p></section>
      <div class="row" style="justify-content:space-between">
        <nav class="chips" aria-label={ctx.t.categories}>
          <a class={`chip ${category ? "" : "on"}`} href={qs({ category: "" }).replace(/category=&?/, "")}>{ctx.t.all}</a>
          {cats.map((k: any) => <a class={`chip ${k.id === category ? "on" : ""}`} href={qs({ category: k.id })}>{loc(ctx.locale, k.name, k.name_ar)}</a>)}
        </nav>
        <form method="get" action="/products" class="row">
          {q ? <input type="hidden" name="q" value={q} /> : null}
          {category ? <input type="hidden" name="category" value={category} /> : null}
          <label class="sr" for="sort">{ctx.t.sort}</label>
          <select id="sort" name="sort" style="width:auto">
            <option value="newest" selected={sort === "newest"}>{ctx.t.newest}</option>
            <option value="price_low" selected={sort === "price_low"}>{ctx.t.price_low}</option>
            <option value="price_high" selected={sort === "price_high"}>{ctx.t.price_high}</option>
          </select>
          <button class="btn ghost" type="submit">{ctx.t.sort}</button>
        </form>
      </div>
      <div class="grid">{products.map((p: any) => <ProductCard p={p} ctx={ctx} />)}</div>
    </Layout>
  )
})

app.get("/search", async (c) => {
  const catsP = storeOf(c).categories().catch(() => [])
  const { ctx } = await context(c)
  const cats = await catsP
  const recent = (getCookie(c, "fos_recent") ?? "").split("|").filter(Boolean).slice(0, 6)
  const ar = ctx.locale === "ar"
  return c.html(
    <Layout ctx={ctx} title={ctx.t.search}>
      <form action="/products" method="get" role="search" class="search-page">
        <label class="sr" for="sq">{ctx.t.search}</label>
        <input id="sq" name="q" type="search" placeholder={ar ? "ابحث..." : "Search..."} autofocus />
      </form>
      {recent.length ? <><h2 class="sub">{ar ? "عمليات البحث الأخيرة" : "Recent searches"}</h2><div class="chips">{recent.map((r) => <a class="chip" href={`/products?q=${encodeURIComponent(r)}`}>{r}</a>)}</div></> : null}
      <h2 class="sub">{ar ? "تصفح الفئات" : "Browse categories"}</h2>
      <nav class="list-nav"><a href="/products">{ctx.t.all}<span aria-hidden="true">›</span></a>{cats.map((k: any) => <a href={`/products?category=${k.id}`}>{loc(ctx.locale, k.name, k.name_ar)}<span aria-hidden="true">›</span></a>)}</nav>
    </Layout>
  )
})

app.get("/products/:handle", async (c) => {
  const deliveryP = storeOf(c).deliveryOptions() // independent of the tenant and the product (never rejects)
  const { store, ctx } = await context(c)
  const res = await store.products(ctx.tenant.region_id, { handle: c.req.param("handle"), limit: 1 })
  const p = res.products?.[0]
  if (!p) return errorPage(c, ctx, "404", 404)
  const variants: any[] = p.variants ?? []
  const chosen = variants.find((v) => v.id === c.req.query("variant")) ?? variants[0]
  const priceOf = (v: any) => ({ amount: v?.calculated_price?.calculated_amount ?? null, currency: v?.calculated_price?.currency_code ?? ctx.tenant.currency_code ?? "bhd" })
  const stockOf = (v: any) => (v?.manage_inventory ? Number(v.inventory_quantity ?? 0) : 99)
  const { amount, currency } = priceOf(chosen)
  const stock = stockOf(chosen)
  const title = loc(ctx.locale, p.title, p.metadata?.title_ar)
  const desc = loc(ctx.locale, p.description, p.metadata?.description_ar)
  const images = [...new Set([p.thumbnail, ...(p.images ?? []).map((i: any) => i.url)].filter(Boolean))] as string[]
  const vLabel = (v: any) => (v.options?.length ? v.options.map((o: any) => o.value).join(" / ") : v.title)
  const url = `${ctx.origin}/products/${p.handle}`
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: title,
    description: desc,
    sku: chosen?.sku,
    image: images.length ? images : undefined,
    brand: { "@type": "Brand", name: ctx.tenant.name },
    offers: variants.map((v) => ({ "@type": "Offer", sku: v.sku ?? undefined, priceCurrency: String(priceOf(v).currency).toUpperCase(), price: priceOf(v).amount, availability: stockOf(v) > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock", url })),
  }
  const cat = p.categories?.[0]
  const delivery = await deliveryP
  const ar = ctx.locale === "ar"
  const soldOut = variants.every((v) => stockOf(v) <= 0)
  return c.html(
    <Layout ctx={ctx} title={`${title} · ${ctx.tenant.name}`} description={desc} jsonLd={jsonLd} canonical={url}>
      <div class="pdp">
        <div class="gallery-wrap">
          <div class="pgallery" aria-label={ar ? "الصور" : "Photos"}>{images.length ? images.map((u, i) => <figure><Pic src={u} alt={i === 0 ? title : ""} eager={i === 0} sizes="(max-width: 760px) 100vw, 560px" />{images.length > 1 ? <figcaption>{i + 1} / {images.length}</figcaption> : null}</figure>) : <figure class="noimg" />}</div>
        </div>
        <div class="pinfo">
          <a class="small muted" href={cat ? `/products?category=${cat.id}` : "/products"}>{cat ? loc(ctx.locale, cat.name, cat.name_ar) : ctx.t.back}</a>
          <div class="row" style="justify-content:space-between;align-items:flex-start;flex-wrap:nowrap">
            <h1>{title}</h1>
            <form method="post" action="/account/wishlist"><input type="hidden" name="product_id" value={p.id} /><input type="hidden" name="back" value={`/products/${p.handle}`} /><button class="icon heart" type="submit" aria-label={ar ? "أضف إلى المفضلة" : "Save to wishlist"}>♡</button></form>
          </div>
          <div class="price big">{money(amount, currency, ctx.locale)}</div>
          <p class="small muted">{stock > 0 ? (stock <= 5 ? fmt(ctx.t.only_left, stock) : ctx.t.in_stock) : ctx.t.out_of_stock}</p>
          <form method="post" action="/cart/add" id="buy">
            {variants.length > 1 ? (
              <fieldset class="opts">
                <legend>{ar ? "اختر" : "Choose option"}</legend>
                {variants.map((v) => <label class={stockOf(v) <= 0 ? "off" : ""}><input type="radio" name="variant_id" value={v.id} checked={v.id === chosen?.id} disabled={stockOf(v) <= 0} /><span>{vLabel(v)}</span></label>)}
              </fieldset>
            ) : <input type="hidden" name="variant_id" value={chosen?.id} />}
            <div class="row">
              <label class="sr" for="qty">{ctx.t.quantity}</label>
              <input id="qty" class="qty" type="number" name="quantity" min="1" max={String(Math.max(1, Math.min(stock, 20)))} value="1" inputmode="numeric" />
            </div>
            <div class="buybar">
              <button class="btn" type="submit" disabled={soldOut}>{ctx.t.add_to_cart}</button>
              <button class="btn ghost" type="submit" name="buy_now" value="1" disabled={soldOut}>{ar ? "اشترِ الآن" : "Buy now"}</button>
            </div>
          </form>
          {desc ? <div class="desc"><p>{desc}</p></div> : null}
          {delivery.length ? (
            <details class="ship" open>
              <summary>{ar ? "التوصيل والاستلام" : "Delivery and pickup"}</summary>
              <ul class="plain">{delivery.map((o: any) => <li><strong>{(ar && o.name_ar) || o.name}</strong> · {Number(o.amount) > 0 ? money(Number(o.amount), o.currency_code, ctx.locale) : (ar ? "مجاني" : "Free")}{o.pickup ? <span class="small muted" style="display:block">{[o.pickup.address, o.pickup.city, o.pickup.hours].filter(Boolean).join(" · ")}</span> : null}</li>)}</ul>
            </details>
          ) : null}
        </div>
      </div>
    </Layout>
  )
})

app.post("/cart/add", async (c) => {
  const { store, ctx } = await context(c)
  const f = await c.req.parseBody()
  const cart = await ensureCart(c, store, ctx.tenant.region_id)
  try {
    await store.addItem(cart.id, String(f.variant_id), Math.max(1, Math.min(20, Number(f.quantity) || 1)))
  } catch (e) {
    return errorPage(c, ctx, e instanceof StoreApiError ? e.message : ctx.t.error_generic, 400)
  }
  if (ctx.loggedIn) await store.customer("POST", "/account/cart", { cart_id: cart.id }).catch(() => undefined)
  return c.redirect(f.buy_now ? "/checkout" : "/cart", 303)
})

app.post("/cart/update", async (c) => {
  const { store } = await context(c)
  const f = await c.req.parseBody()
  const id = getCookie(c, "fos_cart")
  if (id) await store.updateItem(id, String(f.line_id), Math.max(0, Math.min(20, Number(f.quantity) || 0)))
  return c.redirect("/cart", 303)
})

app.post("/cart/promo", async (c) => {
  const { store, ctx } = await context(c)
  const f = await c.req.parseBody()
  const id = getCookie(c, "fos_cart")
  if (!id) return c.redirect("/cart", 303)
  try {
    await store.applyPromo(id, String(f.code ?? "").trim().toUpperCase().slice(0, 40))
  } catch (e) {
    return c.redirect(`/cart?error=${encodeURIComponent(e instanceof StoreApiError ? e.message : ctx.t.error_generic)}`, 303)
  }
  return c.redirect("/cart", 303)
})

app.get("/cart", async (c) => {
  const { store, ctx } = await context(c)
  const id = getCookie(c, "fos_cart")
  const cart = id ? await store.cart(id).catch(() => null) : null
  const err = c.req.query("error")
  if (!cart || !cart.items?.length) {
    return c.html(<Layout ctx={ctx} title={ctx.t.cart}><section class="hero"><h1>{ctx.t.cart}</h1><p>{ctx.t.empty_cart}</p></section><a class="btn" href="/products">{ctx.t.continue_shopping}</a></Layout>)
  }
  return c.html(
    <Layout ctx={ctx} title={`${ctx.t.cart} · ${ctx.tenant.name}`}>
      <section class="hero"><h1>{ctx.t.cart}</h1></section>
      {err ? <div class="alert">{err}</div> : null}
      <div class="two">
        <div class="panel">
          <table class="lines">
            {cart.items.map((i: any) => (
              <tr>
                <td style="width:64px">{i.thumbnail ? <img src={i.thumbnail} alt="" /> : null}</td>
                <td>{loc(ctx.locale, i.product_title ?? i.title, i.variant?.product?.metadata?.title_ar)}<div class="small muted">{money(Number(i.unit_price), cart.currency_code, ctx.locale)}</div></td>
                <td>
                  <div class="stepper">
                    <form method="post" action="/cart/update"><input type="hidden" name="line_id" value={i.id} /><input type="hidden" name="quantity" value={String(Number(i.quantity) - 1)} /><button type="submit" aria-label="−">−</button></form>
                    <span aria-label={ctx.t.quantity}>{i.quantity}</span>
                    <form method="post" action="/cart/update"><input type="hidden" name="line_id" value={i.id} /><input type="hidden" name="quantity" value={String(Number(i.quantity) + 1)} /><button type="submit" aria-label="+">+</button></form>
                  </div>
                  <form method="post" action="/cart/update"><input type="hidden" name="line_id" value={i.id} /><input type="hidden" name="quantity" value="0" /><button class="linkish small" type="submit">{ctx.locale === "ar" ? "إزالة" : "Remove"}</button></form>
                </td>
              </tr>
            ))}
          </table>
          <form method="post" action="/cart/promo" class="row" style="margin-top:16px">
            <label class="sr" for="code">{ctx.t.promo}</label>
            <input id="code" name="code" placeholder={ctx.t.promo} style="max-width:240px" />
            <button class="btn ghost" type="submit">{ctx.t.apply}</button>
            {(cart.promotions ?? []).map((p: any) => <span class="chip on">{p.code}</span>)}
          </form>
        </div>
        <div class="panel">
          <Totals o={cart} ctx={ctx} />
          <p class="small muted">{cartTotalsNote(ctx.locale, ctx.tenant?.charges_vat === true)}</p>
          <a class="btn" style="width:100%;margin-top:8px" href="/checkout">{ctx.t.checkout}</a>
        </div>
      </div>
    </Layout>
  )
})

/**
 * Checkout: one page with progressive sections (customer & delivery method → address or pickup point → payment →
 * review). State lives on the Medusa cart (email, address, shipping method, metadata.sedra_checkout); totals,
 * eligibility and stock are always computed by the server. Guests never have to create an account.
 */
type CheckoutState = { mode?: "delivery" | "pickup"; name?: string; phone?: string; option_id?: string; provider?: string }
const stateOf = (cart: any): CheckoutState => cart?.metadata?.sedra_checkout ?? {}
async function saveState(store: Store, cart: any, patch: CheckoutState) {
  return store.updateCart(cart.id, { metadata: { ...(cart.metadata ?? {}), sedra_checkout: { ...stateOf(cart), ...patch } } })
}
const splitName = (n: string) => { const [f, ...r] = n.trim().split(/\s+/); return { first_name: f ?? "", last_name: r.join(" ") } }

/**
 * Starts the payment-methods read before context(): it does not need the tenant, and the per-request memo hands the
 * same answer to the later paymentProviders() and offlineMethods() calls (never rejects).
 */
const prefetchPayments = (c: C) => void storeOf(c).paymentProviders()

app.get("/checkout", async (c) => {
  prefetchPayments(c)
  const { store, ctx } = await context(c)
  ctx.hideTabs = true
  const id = getCookie(c, "fos_cart")
  const cart = id ? await store.cart(id).catch(() => null) : null
  if (!cart?.items?.length) return c.redirect("/cart", 303)
  const ar = ctx.locale === "ar"
  const st = stateOf(cart)
  const edit = Number(c.req.query("edit") ?? 0)
  const [profile, saved, delivery, gatewaysAll, offlineAll, policy] = await Promise.all([
    ctx.loggedIn ? store.customer("GET", "/account/profile").catch(() => null) : null,
    ctx.loggedIn ? store.customer("GET", "/account/addresses").catch(() => null) : null,
    store.deliveryOptions(), store.paymentProviders(), store.offlineMethods(), store.checkoutPolicy(cart.id),
  ])
  // Checkout authentication policy (strictest business in the cart), explained before any details are collected.
  const notice = checkoutNotice(policy, ctx.locale, ctx.loggedIn)
  const savedAddresses: any[] = saved?.addresses ?? []
  const pickups = delivery.filter((o: any) => o.kind === "pickup"), deliveries = delivery.filter((o: any) => o.kind === "delivery")
  const gateways = gatewaysAll.filter((p) => p.provider !== "sedra_sandbox" && (p.mode === "live" || sandboxCheckout(ctx)))
  const offline = offlineAll.filter((m) => m.applies_to === "any" || m.applies_to === st.mode)
  const done1 = !!(cart.email && st.mode && st.name)
  const done2 = done1 && !!(cart.shipping_address?.address_1 && st.option_id && (cart.shipping_methods ?? []).length)
  const done3 = done2 && !!st.provider
  const open = edit || (!done1 ? 1 : !done2 ? 2 : !done3 ? 3 : 4)
  const err = c.req.query("error")
  const pName = profile ? [profile.first_name, profile.last_name].filter(Boolean).join(" ") : ""
  const methodLabel = (pv?: string) => {
    if (!pv) return ""
    if (pv.startsWith("offline:")) { const m = offlineAll.find((x) => x.method === pv.slice(8)); return m ? (ar ? m.name_ar : m.name_en) : pv }
    if (pv.startsWith("sandbox:")) return pv === "sandbox:decline" ? ctx.t.scenario_decline : ctx.t.scenario_success
    return gatewaysAll.find((g) => g.id === pv)?.name ?? pv
  }
  const Sec: FC<{ n: number; title: string; summary?: string; children?: any }> = ({ n, title, summary, children }) => (
    <section class={`co-sec${open === n ? " open" : ""}${n < open && !edit ? " done" : ""}`} aria-labelledby={`co-${n}`}>
      <div class="co-head"><h2 id={`co-${n}`}><span class="co-n">{n}</span>{title}</h2>{open !== n && summary ? <a class="small" href={`/checkout?edit=${n}`}>{ar ? "تعديل" : "Edit"}</a> : null}</div>
      {open === n ? children : summary ? <p class="small muted">{summary}</p> : null}
    </section>
  )
  const canPay = gateways.length || offline.length || sandboxCheckout(ctx)
  return c.html(
    <Layout ctx={ctx} title={`${ctx.t.checkout} · ${ctx.tenant.name}`}>
      <h1 class="co-title">{ctx.t.checkout}</h1>
      {err ? <div class="alert">{err}</div> : null}
      {notice.message ? <div class="alert info" role="status" id="co-auth">{notice.message}{notice.signIn ? <> <a href="/account/login?next=%2Fcheckout">{ar ? "تسجيل الدخول" : "Sign in"}</a></> : null}{notice.verify ? <> <a href="/account/login?next=%2Fcheckout">{ar ? "تأكيد البريد أو الهاتف" : "Verify your email or phone"}</a></> : null}{notice.register ? <> <a href="/account/register?next=%2Fcheckout">{ar ? "إنشاء حساب" : "Create an account"}</a></> : null}</div> : null}
      <div class="two co">
        <div>
          {notice.block ? null : <>
          <Sec n={1} title={ar ? "العميل والتوصيل" : "Customer & delivery"} summary={done1 ? `${st.name} · ${cart.email} · ${st.mode === "pickup" ? (ar ? "استلام من المتجر" : "Store pickup") : (ar ? "توصيل" : "Delivery")}` : undefined}>
            <form method="post" action="/checkout/details" class="stack">
              {!ctx.loggedIn && notice.guestAllowed ? <p class="small"><a href="/account/login?next=%2Fcheckout">{ar ? "تسجيل الدخول" : "Sign in"}</a> {ar ? "أو تابع كضيف." : "or continue as a guest."}</p> : null}
              <label for="nm">{ar ? "الاسم الكامل" : "Full name"}</label><input id="nm" name="name" required autocomplete="name" value={st.name ?? pName} />
              <label for="ph">{ar ? "رقم الجوال" : "Mobile number"}</label><input id="ph" name="phone" type="tel" required autocomplete="tel" value={st.phone ?? profile?.phone ?? "+973"} />
              <label for="em">{ctx.t.email}</label><input id="em" name="email" type="email" required autocomplete="email" value={cart.email ?? profile?.email ?? ""} />
              <fieldset class="seg"><legend>{ar ? "طريقة الاستلام" : "Delivery method"}</legend>
                {deliveries.length || !pickups.length ? <label><input type="radio" name="mode" value="delivery" checked={st.mode !== "pickup"} /> <span>{ar ? "توصيل" : "Delivery"}</span></label> : null}
                {pickups.length ? <label><input type="radio" name="mode" value="pickup" checked={st.mode === "pickup" || !deliveries.length} /> <span>{ar ? "استلام من المتجر" : "Store pickup"}</span></label> : null}
              </fieldset>
              <button class="btn" type="submit">{ar ? "متابعة" : "Continue"}</button>
            </form>
          </Sec>
          <Sec n={2} title={st.mode === "pickup" ? (ar ? "نقطة الاستلام" : "Pickup point") : (ar ? "عنوان التوصيل" : "Delivery address")} summary={done2 ? [cart.shipping_address?.address_1, cart.shipping_address?.city].filter(Boolean).join(", ") + ` · ${cart.shipping_methods?.[0]?.name ?? ""}` : undefined}>
            <form method="post" action="/checkout/address" class="stack">
              {st.mode === "pickup" ? (
                pickups.map((o: any, i: number) => <label class="opt"><input type="radio" name="option_id" value={o.id} checked={st.option_id ? st.option_id === o.id : i === 0} required /> <span class="grow"><strong>{(ar && o.name_ar) || o.name}</strong><span class="small muted" style="display:block">{[o.pickup?.address, o.pickup?.city, o.pickup?.hours].filter(Boolean).join(" · ")}</span></span><span class="price">{Number(o.amount) > 0 ? money(Number(o.amount), o.currency_code, ctx.locale) : (ar ? "مجاني" : "Free")}</span></label>)
              ) : (
                <>
                  {savedAddresses.map((x, i) => <label class="opt"><input type="radio" name="saved_address_id" value={x.id} checked={i === 0} /> <span class="grow">{addressLine(x)}</span></label>)}
                  {savedAddresses.length ? <label class="opt"><input type="radio" name="saved_address_id" value="" /> <span class="grow">{ar ? "عنوان جديد" : "New address"}</span></label> : null}
                  <div class="form-grid">
                    <div><label for="ba">{ar ? "المجمع / المنطقة" : "Block / area"}</label><input id="ba" name="area" autocomplete="address-level3" /></div>
                    <div><label for="rd">{ar ? "الطريق" : "Road"}</label><input id="rd" name="road" /></div>
                    <div><label for="bd">{ar ? "المبنى / الشقة" : "Building / flat"}</label><input id="bd" name="building" /></div>
                    <div><label for="ct">{ctx.t.city}</label><input id="ct" name="city" autocomplete="address-level2" value="Manama" /></div>
                    <div class="full"><label for="ins">{ar ? "تعليمات التوصيل" : "Delivery instructions"}</label><input id="ins" name="instructions" maxlength={300} /></div>
                    {ctx.loggedIn ? <label class="full opt"><input type="checkbox" name="save_address" value="1" checked /> {ar ? "احفظ هذا العنوان في حسابي" : "Save this address to my account"}</label> : null}
                  </div>
                  <h3>{ar ? "خيار التوصيل" : "Delivery option"}</h3>
                  {deliveries.map((o: any, i: number) => <label class="opt"><input type="radio" name="option_id" value={o.id} checked={st.option_id ? st.option_id === o.id : i === 0} required /> <span class="grow">{(ar && o.name_ar) || o.name}{o.description ? <span class="small muted" style="display:block">{o.description}</span> : null}</span><span class="price">{Number(o.amount) > 0 ? money(Number(o.amount), o.currency_code, ctx.locale) : (ar ? "مجاني" : "Free")}</span></label>)}
                </>
              )}
              <button class="btn" type="submit">{ar ? "متابعة" : "Continue"}</button>
            </form>
          </Sec>
          <Sec n={3} title={ctx.t.payment} summary={done3 ? methodLabel(st.provider) : undefined}>
            {canPay ? (
              <form method="post" action="/checkout/payment" class="stack">
                <p class="small muted">{ar ? "اختر طريقة متاحة." : "Choose an available method."}</p>
                {offline.map((m, i) => <label class="opt"><input type="radio" name="provider" value={`offline:${m.method}`} checked={st.provider ? st.provider === `offline:${m.method}` : i === 0} /> <span class="grow"><strong>{ar ? m.name_ar : m.name_en}</strong><span class="small muted" style="display:block">{(ar ? m.instructions_ar : m.instructions_en) || (m.method === "bank_transfer" ? (ar ? "تظهر التعليمات بعد الطلب" : "Instructions after the order") : (ar ? "ادفع عند الاستلام" : "Pay when you receive it"))}</span></span></label>)}
                {gateways.map((g) => <label class="opt"><input type="radio" name="provider" value={g.id} checked={st.provider === g.id} /> <span class="grow">{g.name}{g.mode === "sandbox" ? ` (${ar ? "تجريبي" : "test"})` : ""}</span></label>)}
                {sandboxCheckout(ctx) ? <><p class="small muted">{ctx.tenant.demo_data === false ? ctx.t.test_checkout : ctx.t.sandbox_note}</p><label class="opt"><input type="radio" name="provider" value="sandbox:success" checked={!st.provider && !offline.length && !gateways.length} /> {ctx.t.scenario_success}</label><label class="opt"><input type="radio" name="provider" value="sandbox:decline" /> {ctx.t.scenario_decline}</label></> : null}
                <button class="btn" type="submit">{ar ? "مراجعة الطلب" : "Review order"}</button>
              </form>
            ) : <div class="alert info">{ctx.t.checkout_closed}</div>}
          </Sec>
          {open === 4 ? (
            <section class="co-sec open">
              <div class="co-head"><h2><span class="co-n">4</span>{ar ? "مراجعة الطلب" : "Review order"}</h2></div>
              <table class="lines">{cart.items.map((i: any) => <tr><td>{loc(ctx.locale, i.product_title ?? i.title, i.variant?.product?.metadata?.title_ar)} × {i.quantity}</td><td class="price">{money(Number(i.total ?? Number(i.unit_price) * Number(i.quantity)), cart.currency_code, ctx.locale)}</td></tr>)}</table>
              <form method="post" action="/checkout/complete">
                <input type="hidden" name="option_id" value={st.option_id} />
                <input type="hidden" name="provider" value={st.provider} />
                <input type="hidden" name="submit_key" value={cart.id} />
                <button class="btn accent big-cta" type="submit">{ctx.t.place_order}</button>
              </form>
              <p class="small muted">{st.provider?.startsWith("offline:") ? (ar ? "لن يُسجَّل الطلب كمدفوع حتى يستلم المتجر المبلغ." : "Your order is not marked paid until the store receives the payment.") : null}</p>
            </section>
          ) : null}
          </>}
        </div>
        <aside class="panel co-sum"><h2>{ar ? "الملخص" : "Summary"}</h2><Totals o={cart} ctx={ctx} /></aside>
      </div>
    </Layout>
  )
})

app.post("/checkout/details", async (c) => {
  const { store, ctx } = await context(c)
  const id = getCookie(c, "fos_cart")
  const cart = id ? await store.cart(id).catch(() => null) : null
  if (!cart) return c.redirect("/cart", 303)
  const f = await c.req.parseBody()
  const s = (k: string, n = 120) => String(f[k] ?? "").trim().slice(0, n)
  if (!s("name") || !s("email", 200)) return c.redirect(`/checkout?edit=1&error=${encodeURIComponent(ctx.t.error_generic)}`, 303)
  try {
    const mode = f.mode === "pickup" ? "pickup" : "delivery"
    const prev = stateOf(cart)
    await store.updateCart(cart.id, { email: s("email", 200), metadata: { ...(cart.metadata ?? {}), sedra_checkout: { ...prev, name: s("name"), phone: s("phone", 30), mode, ...(prev.mode !== mode ? { option_id: undefined, provider: undefined } : {}) } } })
  } catch (e) { return c.redirect(`/checkout?edit=1&error=${encodeURIComponent(e instanceof StoreApiError ? e.message : ctx.t.error_generic)}`, 303) }
  return c.redirect("/checkout", 303)
})

app.post("/checkout/address", async (c) => {
  const { store, ctx } = await context(c)
  const id = getCookie(c, "fos_cart")
  const cart = id ? await store.cart(id).catch(() => null) : null
  if (!cart) return c.redirect("/cart", 303)
  const f = await c.req.parseBody()
  const s = (k: string, n = 120) => String(f[k] ?? "").trim().slice(0, n)
  const st = stateOf(cart)
  const optionId = s("option_id", 64)
  // Live, never cached or stale: a just-disabled option must not be accepted.
  const delivery = await store.deliveryOptionsLive().catch(() => [] as any[])
  const option = delivery.find((o: any) => o.id === optionId && o.kind === (st.mode === "pickup" ? "pickup" : "delivery"))
  if (!option) return c.redirect(`/checkout?edit=2&error=${encodeURIComponent(ctx.t.error_generic)}`, 303)
  const nm = splitName(st.name ?? "")
  let addr: any
  if (st.mode === "pickup") {
    // Pickup: no delivery address; the cart carries the customer's contact and the pickup point.
    addr = { ...nm, phone: st.phone ?? "", address_1: (option.pickup?.name ?? option.name).slice(0, 200), address_2: option.pickup?.address?.slice(0, 200), city: option.pickup?.city ?? "Manama", country_code: "bh" }
  } else if (f.saved_address_id && ctx.loggedIn) {
    const x = ((await store.customer("GET", "/account/addresses").catch(() => null))?.addresses ?? []).find((y: any) => y.id === String(f.saved_address_id))
    if (!x) return c.redirect("/checkout?edit=2", 303)
    addr = { first_name: x.first_name ?? nm.first_name, last_name: x.last_name ?? nm.last_name, address_1: addressLine({ ...x, label: null }).slice(0, 200), address_2: x.instructions ?? undefined, city: x.city ?? x.area ?? "", phone: x.phone ?? st.phone ?? "", country_code: x.country_code ?? "bh", postal_code: x.postal_code ?? undefined }
  } else {
    const line = [s("building") && `Building ${s("building")}`, s("road") && `Road ${s("road")}`, s("area") && `Block/Area ${s("area")}`].filter(Boolean).join(", ")
    if (!line) return c.redirect(`/checkout?edit=2&error=${encodeURIComponent(ctx.locale === "ar" ? "أدخل العنوان" : "Enter the address")}`, 303)
    addr = { ...nm, phone: st.phone ?? "", address_1: line.slice(0, 200), address_2: s("instructions", 200) || undefined, city: s("city") || s("area") || "Manama", country_code: "bh" }
    if (ctx.loggedIn && f.save_address === "1") await store.customer("POST", "/account/addresses", { first_name: nm.first_name || null, last_name: nm.last_name || null, phone: st.phone ?? null, country_code: "bh", area: s("area") || null, road: s("road") || null, building: s("building") || null, city: s("city") || null, instructions: s("instructions", 300) || null }).catch(() => undefined)
  }
  try {
    await store.updateCart(cart.id, { shipping_address: addr, billing_address: addr })
    await store.call("POST", `/store/carts/${cart.id}/shipping-methods`, { option_id: option.id }, { auth: true })
    await saveState(store, await store.cart(cart.id), { option_id: option.id })
  } catch (e) { return c.redirect(`/checkout?edit=2&error=${encodeURIComponent(e instanceof StoreApiError ? e.message : ctx.t.error_generic)}`, 303) }
  return c.redirect("/checkout", 303)
})

app.post("/checkout/payment", async (c) => {
  const { store, ctx } = await context(c)
  const id = getCookie(c, "fos_cart")
  const cart = id ? await store.cart(id).catch(() => null) : null
  if (!cart) return c.redirect("/cart", 303)
  const f = await c.req.parseBody()
  const pv = String(f.provider ?? "")
  const st = stateOf(cart)
  // Only methods the server reports for this business and this delivery choice are accepted.
  const ok = pv.startsWith("offline:") ? (await store.offlineMethods()).some((m) => `offline:${m.method}` === pv && (m.applies_to === "any" || m.applies_to === st.mode))
    : pv.startsWith("sandbox:") ? sandboxCheckout(ctx) : (await store.paymentProviders()).some((p) => p.id === pv && (p.mode === "live" || sandboxCheckout(ctx)))
  if (!ok) return c.redirect(`/checkout?edit=3&error=${encodeURIComponent(ctx.t.checkout_closed)}`, 303)
  await saveState(store, cart, { provider: pv })
  return c.redirect("/checkout", 303)
})

app.post("/checkout/complete", async (c) => {
  const { store, ctx } = await context(c)
  const id = getCookie(c, "fos_cart")
  if (!id) return c.redirect("/cart", 303)
  const f = await c.req.parseBody()
  // The cart's own delivery choice (saved state and shipping method), and the posted one, must still be enabled,
  // read live (never a cached or stale list).
  const cart = await store.cart(id).catch(() => null)
  if (!cart) return c.redirect("/cart", 303)
  const live = await store.deliveryOptionsLive().catch(() => [] as any[])
  const chosen = [String(f.option_id ?? ""), stateOf(cart).option_id, ...(cart.shipping_methods ?? []).map((m: any) => m.shipping_option_id)].filter(Boolean) as string[]
  if (!chosen.length || !chosen.every((o) => live.some((x: any) => x.id === o))) return c.redirect(`/checkout?edit=2&error=${encodeURIComponent(ctx.t.error_generic)}`, 303)
  const choice = String(f.provider ?? (f.scenario ? `sandbox:${f.scenario}` : "sandbox:success"))
  if (choice.startsWith("offline:")) {
    // Offline payment: the order is placed NOT PAID; the business records the payment when it receives it.
    const method = choice.slice(8)
    if (!(await store.offlineMethods()).some((m) => m.method === method)) return c.redirect(`/checkout?error=${encodeURIComponent(ctx.t.checkout_closed)}`, 303)
    try {
      const r = await store.placeOfflineOrder(id, String(f.option_id), method)
      if (r.type !== "order") return c.redirect(`/checkout?error=${encodeURIComponent(ctx.t.error_generic)}`, 303)
      deleteCookie(c, "fos_cart", { path: "/" })
      setCookie(c, "fos_last_order", r.order.id, { ...COOKIE, maxAge: 3600 })
      setCookie(c, "fos_last_method", method, { ...COOKIE, maxAge: 3600 })
      return c.redirect(`/order/${r.order.id}`, 303)
    } catch (e: any) {
      const mismatch = /needs a (pickup|delivery) option|method_needs/i.test(String(e?.message ?? ""))
      return c.redirect(`/checkout?error=${encodeURIComponent(mismatch ? ctx.t.error_offline_mismatch : ctx.t.error_generic)}`, 303)
    }
  }
  if (!choice.startsWith("sandbox:")) {
    // Gateway payment: the provider's page takes the payment; Sedra confirms it server-side on return.
    const g = (await store.paymentProviders()).find((p) => p.id === choice && p.provider !== "sedra_sandbox")
    if (!g || (g.mode !== "live" && !sandboxCheckout(ctx))) return c.redirect(`/checkout?error=${encodeURIComponent(ctx.t.checkout_closed)}`, 303)
    try {
      const url = new URL(c.req.url)
      const to = await store.startGatewayPayment(id, String(f.option_id), g.id, `${url.origin}${c.env.BASE_PATH ?? ""}/checkout/return`)
      if (!to || !/^https:\/\//.test(to)) throw new Error("no payment page")
      return c.redirect(to, 303)
    } catch {
      return c.redirect(`/checkout?error=${encodeURIComponent(ctx.t.error_payment)}`, 303)
    }
  }
  const scenario = choice === "sandbox:decline" ? "decline" : "success"
  if (!sandboxCheckout(ctx)) return c.redirect(`/checkout?error=${encodeURIComponent(ctx.t.checkout_closed)}`, 303)
  try {
    const r = await store.placeOrder(id, String(f.option_id), scenario)
    if (r.type !== "order") return c.redirect(`/checkout?error=${encodeURIComponent(ctx.t.error_payment)}`, 303)
    deleteCookie(c, "fos_cart", { path: "/" })
    setCookie(c, "fos_last_order", r.order.id, { ...COOKIE, maxAge: 3600 })
    return c.redirect(`/order/${r.order.id}`, 303)
  } catch (e) {
    return c.redirect(`/checkout?error=${encodeURIComponent(ctx.t.error_payment)}`, 303)
  }
})

/** Back from a payment gateway: Sedra completes the cart only if the provider confirms the payment. */
app.get("/checkout/return", async (c) => {
  const { store, ctx } = await context(c)
  const id = getCookie(c, "fos_cart")
  if (!id) return c.redirect("/cart", 303)
  try {
    const r = await store.completeCart(id)
    if (r.type !== "order") return c.redirect(`/checkout?error=${encodeURIComponent(ctx.t.error_payment)}`, 303)
    deleteCookie(c, "fos_cart", { path: "/" })
    setCookie(c, "fos_last_order", r.order.id, { ...COOKIE, maxAge: 3600 })
    return c.redirect(`/order/${r.order.id}`, 303)
  } catch {
    return c.redirect(`/checkout?error=${encodeURIComponent(ctx.t.error_payment)}`, 303)
  }
})

app.get("/order/:id", async (c) => {
  const { store, ctx } = await context(c)
  const oid = c.req.param("id")
  // Only the buyer's browser (cookie) or a logged-in customer can view the confirmation page.
  if (getCookie(c, "fos_last_order") !== oid && !ctx.loggedIn) return errorPage(c, ctx, "404", 404)
  const o = await store.order(oid).catch(() => null)
  if (!o) return errorPage(c, ctx, "404", 404)
  const lastMethod = getCookie(c, "fos_last_method")
  const pay = lastMethod ? (await store.offlineMethods()).find((m) => m.method === lastMethod) : undefined
  const ar = ctx.locale === "ar"
  return c.html(
    <Layout ctx={ctx} title={`${ctx.t.order} #${o.display_id}`}>
      <div class="confirm">
        <span class="ok-mark" aria-hidden="true">✓</span>
        <h1>{ar ? "تم استلام طلبك" : "Order received"}</h1>
        <p>{ctx.t.order} #{o.display_id}</p>
        {pay ? <p><span class="chip">{ar ? "الدفع معلّق" : "Payment pending"}</span></p> : null}
        {pay ? <p class="small muted">{ar ? "اتبع تعليمات الدفع أدناه. لن يُسجَّل الطلب كمدفوع حتى يستلم المتجر المبلغ." : "Follow the payment instructions below. Your order is not marked paid until the store receives it."}</p> : null}
        <div class="row" style="justify-content:center">{ctx.loggedIn ? <a class="btn" href={`/account/orders/${o.id}`}>{ar ? "عرض الطلب" : "View order"}</a> : null}<a class="btn ghost" href="/products">{ctx.t.continue_shopping}</a></div>
      </div>
      {pay ? (
        <div class="panel">
          <h2>{ctx.t.payment_instructions}: {ar ? pay.name_ar : pay.name_en}</h2>
          {(ar ? pay.instructions_ar : pay.instructions_en) ? <p>{ar ? pay.instructions_ar : pay.instructions_en}</p> : null}
          {pay.bank ? (
            <table class="lines">
              <tr><td>{ctx.t.bank_name}</td><td>{pay.bank.bank_name}</td></tr>
              <tr><td>{ctx.t.account_name}</td><td>{pay.bank.account_name}</td></tr>
              <tr><td>{ctx.t.iban}</td><td dir="ltr">{pay.bank.iban}</td></tr>
              {pay.bank.swift ? <tr><td>{ctx.t.swift}</td><td dir="ltr">{pay.bank.swift}</td></tr> : null}
            </table>
          ) : null}
          {pay.bank && (ar ? pay.bank.reference_instructions_ar : pay.bank.reference_instructions_en) ? <p class="small">{ar ? pay.bank.reference_instructions_ar : pay.bank.reference_instructions_en} #{o.display_id}</p> : null}
        </div>
      ) : null}
      <div class="panel">
        <h2>{ctx.t.order} #{o.display_id}</h2>
        <table class="lines">{(o.items ?? []).map((i: any) => <tr><td>{i.title}</td><td>× {i.quantity}</td><td class="price">{money(Number(i.unit_price) * Number(i.quantity), o.currency_code, ctx.locale)}</td></tr>)}</table>
        <Totals o={o} ctx={ctx} />
      </div>
      <a class="btn ghost" href="/products">{ctx.t.continue_shopping}</a>
    </Layout>
  )
})

/** `next`: where to return after registering (already validated with safeLocalPath; "" when none). */
const authForm = (ctx: Ctx, mode: "login" | "register", err?: string, next = "") => (
  <Layout ctx={ctx} title={mode === "login" ? ctx.t.sign_in : ctx.t.register}>
    <section class="hero"><h1>{mode === "login" ? ctx.t.sign_in : ctx.t.register}</h1></section>
    {err ? <div class="alert">{err}</div> : null}
    <form class="panel" method="post" action={`/account/${mode}`} style="max-width:460px">
      {mode === "register" && next ? <input type="hidden" name="next" value={next} /> : null}
      {mode === "register" ? (
        <div class="form-grid">
          <div><label for="fn">{ctx.t.first_name}</label><input id="fn" name="first_name" required autocomplete="given-name" /></div>
          <div><label for="ln">{ctx.t.last_name}</label><input id="ln" name="last_name" required autocomplete="family-name" /></div>
        </div>
      ) : null}
      <label for="em" style="margin-top:12px">{ctx.t.email}</label><input id="em" name="email" type="email" required autocomplete="email" />
      <label for="pw" style="margin-top:12px">{ctx.t.password}</label><input id="pw" name="password" type="password" required minlength={8} autocomplete={mode === "login" ? "current-password" : "new-password"} />
      <button class="btn" style="margin-top:16px;width:100%" type="submit">{mode === "login" ? ctx.t.sign_in : ctx.t.register}</button>
      <p class="small"><a href={mode === "login" ? "/account/register" : "/account/login"}>{mode === "login" ? ctx.t.register : ctx.t.sign_in}</a></p>
    </form>
  </Layout>
)

storeAccountRoutes(app, { context, Layout, signIn: (c, token) => signIn(c, token) })
app.get("/account/login", async (c) => c.html(authForm((await context(c)).ctx, "login")))
/** A return path after registering (checkout's notice links here with next=/checkout); "" when absent or unsafe. */
const registerNext = (c: C, v: unknown) => (typeof v === "string" && v ? safeLocalPath(v, new URL(c.req.url).origin, "", "") : "")
app.get("/account/register", async (c) => c.html(authForm((await context(c)).ctx, "register", undefined, registerNext(c, c.req.query("next")))))

async function signIn(c: C, token: string) {
  setCookie(c, "fos_ct", token, { ...COOKIE, maxAge: 60 * 60 * 24 * 14 })
  const s = new Store(c.env, token)
  await s.linkCustomer().catch(() => undefined)
  // Persistent cart: attach this browser's guest cart to the account, or recover the account's open cart here.
  const guest = getCookie(c, "fos_cart")
  if (guest) {
    if (await s.attachCart(guest)) await s.customer("POST", "/account/cart", { cart_id: guest }).catch(() => undefined)
  } else {
    const saved = await s.customer("GET", "/account/cart").catch(() => null)
    if (saved?.cart_id) setCookie(c, "fos_cart", saved.cart_id, { ...COOKIE, maxAge: 60 * 60 * 24 * 30 })
  }
}

app.post("/account/login", async (c) => {
  const { store, ctx } = await context(c)
  const f = await c.req.parseBody()
  try {
    await signIn(c, await store.login(String(f.email), String(f.password)))
    return c.redirect("/account", 303)
  } catch {
    return c.html(authForm(ctx, "login", ctx.t.error_login), 401)
  }
})

app.post("/account/register", async (c) => {
  const { store, ctx } = await context(c)
  const f = await c.req.parseBody()
  try {
    await signIn(c, await store.register(String(f.email), String(f.password), String(f.first_name).slice(0, 60), String(f.last_name).slice(0, 60)))
    return c.redirect(registerNext(c, f.next) || "/account", 303)
  } catch (e) {
    return c.html(authForm(ctx, "register", e instanceof StoreApiError ? e.message : ctx.t.error_generic, registerNext(c, f.next)), 400)
  }
})

app.post("/account/logout", (c) => {
  deleteCookie(c, "fos_ct", { path: "/" })
  deleteCookie(c, "fos_cart", { path: "/" })
  return c.redirect("/", 303)
})

app.get("/robots.txt", (c) => {
  const b = new URL(c.req.url).origin + (c.env.BASE_PATH ?? "")
  const p = c.env.BASE_PATH ?? ""
  return c.text(`User-agent: *\nAllow: /\nDisallow: ${p}/cart\nDisallow: ${p}/checkout\nDisallow: ${p}/account\nSitemap: ${b}/sitemap.xml\n`, 200, { "cache-control": "public, max-age=3600" })
})

app.get("/sitemap.xml", async (c) => {
  const { store, ctx } = await context(c)
  const res = await store.products(ctx.tenant.region_id, { limit: 200 })
  const urls = ["/", "/products", ...res.products.map((p: any) => `/products/${p.handle}`)]
  const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${ctx.origin}${u}</loc></url>`).join("")}</urlset>`
  return c.body(xml, 200, { "content-type": "application/xml", "cache-control": "public, max-age=3600" })
})

app.get("/health", (c) => c.json({ service: "sedra-storefront", ok: true }))

app.onError((err, c) => {
  console.error(err)
  return c.text("Something went wrong / حدث خطأ", 500)
})

export default {
  async fetch(req: Request, env: Env, ctx: any) {
    setCatalogImageSizes(env.CATALOG_IMAGE_SIZES === "1")
    const url = new URL(req.url)
    if (url.pathname === "/_sedra/edge-health") return readEdgeHealth(req, env)
    const obs = new Obs(ctx)
    // Per-request copy: the shopper's IP (set by Cloudflare's edge) is signed on Core calls (medusa.ts, client-ip.ts),
    // and the request's Core timings (edge.ts).
    const e: Env = { ...env, CLIENT_IP: req.headers.get("cf-connecting-ip") ?? undefined, OBS: obs }
    let res: Response
    try {
      res = (await handleAddress(app, req, e, ctx)) ?? (await app.fetch(req, e, ctx))
    } catch (err) {
      // Outside the app (address resolution): same answer as the app's unavailable page, never an internal message.
      console.error(JSON.stringify({ msg: "storefront.error", kind: err instanceof StoreApiError ? `core_${err.status}` : "error" }))
      res = new Response("Temporarily unavailable. Please try again. / غير متاح مؤقتًا. يرجى المحاولة مرة أخرى.", { status: 503, headers: { "retry-after": "30", "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" } })
    }
    const inner = env.ROOT_HOST && url.hostname === env.ROOT_HOST ? "/" + url.pathname.split("/").slice(2).join("/") : url.pathname
    // Server-Timing only for a debug request carrying the edge-health token, and never on shopper-specific pages.
    const debug = !!env.EDGE_HEALTH_TOKEN && sameSecret(req.headers.get("x-sedra-debug") ?? "", env.EDGE_HEALTH_TOKEN)
    return obs.finish(req, res, routeOf(inner), debug && !isPrivatePage(inner))
  },
  async scheduled(event: { cron?: string }, env: Env, ctx: { waitUntil: (p: Promise<unknown>) => void }) {
    ctx.waitUntil(runEdgeProbe(env, event?.cron))
  },
}
