import { Hono } from "hono"
import type { Context } from "hono"
import type { FC } from "hono/jsx"
import { getCookie, setCookie, deleteCookie } from "hono/cookie"
import { secureHeaders } from "hono/secure-headers"
import { Store, StoreApiError, type Env } from "./medusa"
import { handleAddress } from "./address"
import { t, loc, money, fmt, type Locale } from "./i18n"
import { Layout, ProductCard, Totals, variantPrice, purchasable, stockOf, type Ctx } from "./views"
import { Pic, Sections, collectionsOf, localizedName, tx } from "./site"
import { storeAccountRoutes, addressLine } from "./account"
import { feedItems, googleFeed, acpFeed } from "./feeds"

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
    const r = await fetch(`${c.env.MEDUSA_URL.replace(/\/$/, "")}/sedra/sites/resolve?host=${encodeURIComponent(host)}`)
    const j: any = r.ok ? await r.json().catch(() => null) : null
    hit = { at: Date.now(), key: j?.publishable_key ?? null }
    if (hostCache.size > 1000) hostCache.clear()
    hostCache.set(host, hit)
  }
  if (!hit.key) return c.text("This website is not connected to Sedra.", 404, { "cache-control": "no-store" })
  c.env = { ...c.env, PUBLISHABLE_KEY: hit.key }
  return next()
})

app.use("*", secureHeaders({ xFrameOptions: "DENY", referrerPolicy: "strict-origin-when-cross-origin", contentSecurityPolicy: { defaultSrc: ["'self'"], imgSrc: ["'self'", "https:", "data:"], styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"], fontSrc: ["https://fonts.gstatic.com"], scriptSrc: ["'self'"], connectSrc: ["'self'"], formAction: ["'self'"], frameAncestors: ["'none'"], baseUri: ["'self'"] } }))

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

async function context(c: C) {
  const store = new Store(c.env, getCookie(c, "fos_ct"))
  // Preview links (?preview=<token>) from the Sedra app show the unpublished draft for this browser session.
  const qPreview = c.req.query("preview")
  if (qPreview && /^[A-Za-z0-9_-]{10,200}$/.test(qPreview)) setCookie(c, "fos_preview", qPreview, { ...COOKIE, maxAge: 60 * 60 })
  const previewToken = qPreview ?? getCookie(c, "fos_preview")
  const [tenant, site] = await Promise.all([store.tenant(), store.site(previewToken)])
  const qLang = c.req.query("lang")
  const locale: Locale = (qLang === "ar" || qLang === "en" ? qLang : (getCookie(c, "fos_lang") as Locale)) || tenant.default_locale || "en"
  let cartCount = 0
  const cartId = getCookie(c, "fos_cart")
  if (cartId) {
    try {
      const cart = await store.cart(cartId)
      cartCount = (cart.items ?? []).reduce((s: number, i: any) => s + Number(i.quantity), 0)
    } catch {
      deleteCookie(c, "fos_cart", { path: "/" })
    }
  }
  const url = new URL(c.req.url)
  const ctx: Ctx = { tenant, locale, t: t(locale), path: url.pathname + url.search.replace(/[?&]added=1/, ""), cartCount, loggedIn: !!getCookie(c, "fos_ct"), origin: siteOrigin(c, tenant), site: site?.config ?? null, preview: site?.mode === "preview" }
  if (url.searchParams.get("added") === "1") ctx.toast = { text: locale === "ar" ? "أُضيف إلى السلة" : "Added to cart", href: "/cart", link: locale === "ar" ? "عرض السلة" : "View cart" }
  return { store, ctx }
}

/** Canonical public base for links in SEO tags and the sitemap: the business's website URL, else where we are served. */
function siteOrigin(c: C, tenant: any) {
  return String(tenant?.website_url ?? new URL(c.req.url).origin + (c.env.BASE_PATH ?? "")).replace(/\/$/, "")
}

/**
 * Until a live payment gateway is enabled, real merchants accept no public checkout: only the sandbox exists.
 * Sandbox checkout is open on demonstration and test businesses, and on a real merchant only inside a preview
 * session opened from the Sedra app (controlled test checkout, marked on the order and excluded from reports).
 */
const sandboxCheckout = (ctx: Ctx) => ctx.tenant.is_test_business === true || ctx.tenant.demo_data !== false || ctx.preview === true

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
  const next = c.req.query("next") ?? "/"
  return c.redirect(next.startsWith("/") && !next.startsWith("//") ? next.replace(/([?&])lang=(en|ar)&?/, "$1") : "/")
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

const sitePage = async (c: C, store: Store, ctx: Ctx, page: { title?: any; sections: any[]; seo?: any }, isHome: boolean) => {
  const [products, categories] = await Promise.all([sectionProducts(store, ctx, page.sections), page.sections.some((x: any) => x.type === "category_grid") ? store.categories().catch(() => []) : Promise.resolve([])])
  const s = ctx.site
  const seoTitle = tx(ctx.locale, page.seo?.title) || (isHome ? tx(ctx.locale, s.seo?.title) : "") || (isHome ? localizedName(ctx) : `${tx(ctx.locale, page.title)} · ${localizedName(ctx)}`)
  const desc = tx(ctx.locale, page.seo?.description) || tx(ctx.locale, s.seo?.description) || undefined
  const jsonLd = isHome ? [{ "@context": "https://schema.org", "@type": "WebSite", name: localizedName(ctx), url: `${ctx.origin}/`, potentialAction: { "@type": "SearchAction", target: `${ctx.origin}/products?q={search_term_string}`, "query-input": "required name=search_term_string" } }, { "@context": "https://schema.org", "@type": "Store", name: localizedName(ctx), url: ctx.origin, ...(s.branding?.logo_url ? { logo: s.branding.logo_url } : {}), ...(s.contact?.phone ? { telephone: s.contact.phone } : {}), ...(s.contact?.email ? { email: s.contact.email } : {}), currenciesAccepted: String(ctx.tenant.currency_code ?? "bhd").toUpperCase(), sameAs: (s.social ?? []).map((x: any) => x.url) }] : undefined
  return c.html(
    <Layout ctx={ctx} title={seoTitle} description={desc} jsonLd={jsonLd}>
      {!isHome ? <h1>{tx(ctx.locale, page.title)}</h1> : null}
      <Sections ctx={ctx} sections={page.sections} products={products} categories={categories} />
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
  const [cats, prods] = await Promise.all([store.categories(), store.products(ctx.tenant.region_id, { limit: 8, order: "-created_at" })])
  const tn = ctx.tenant
  return c.html(
    <Layout ctx={ctx} title={tn.name} description={tn.content?.seo_description?.[ctx.locale]} jsonLd={{ "@context": "https://schema.org", "@type": "Store", name: tn.name, url: ctx.origin, currenciesAccepted: "BHD", areaServed: "BH" }}>
      <section class="hero">
        <h1>{tn.content?.hero_title?.[ctx.locale] ?? tn.name}</h1>
        {tn.content?.hero_subtitle?.[ctx.locale] ? <p>{tn.content.hero_subtitle[ctx.locale]}</p> : null}
      </section>
      <nav class="chips" aria-label={ctx.t.categories}>
        {cats.map((k: any) => <a class="chip" href={`/products?category=${k.id}`}>{loc(ctx.locale, k.name, k.name_ar)}</a>)}
      </nav>
      <h2>{ctx.t.featured}</h2>
      <div class="grid">{prods.products.map((p: any) => <ProductCard p={p} ctx={ctx} />)}</div>
    </Layout>
  )
})

/** Product titles for native search suggestions (<datalist>, no script needed). */
async function suggestions(store: Store, ctx: Ctx) {
  const r = await store.products(ctx.tenant.region_id, { limit: 100 }).catch(() => ({ products: [] }))
  return [...new Set((r.products ?? []).map((p: any) => loc(ctx.locale, p.title, p.metadata?.title_ar)))].slice(0, 100) as string[]
}
const Suggest = ({ id, items }: { id: string; items: string[] }) => <datalist id={id}>{items.map((x) => <option value={x} />)}</datalist>

app.get("/products", async (c) => {
  const { store, ctx } = await context(c)
  const ar = ctx.locale === "ar"
  const q = (c.req.query("q") ?? "").slice(0, 100)
  const category = c.req.query("category") ?? ""
  const sort = c.req.query("sort") ?? "newest"
  const inStock = c.req.query("stock") === "1"
  if (q.trim()) setCookie(c, "fos_recent", [q.trim().replace(/\|/g, " ").slice(0, 40), ...(getCookie(c, "fos_recent") ?? "").split("|").filter((x) => x && x !== q.trim())].slice(0, 6).join("|"), { ...COOKIE, maxAge: 60 * 60 * 24 * 90 })
  const [cats, res, sugg] = await Promise.all([store.categories(), store.products(ctx.tenant.region_id, { q: q || undefined, category_id: category || undefined, limit: 60, order: sort === "newest" ? "-created_at" : undefined }), suggestions(store, ctx)])
  let products: any[] = res.products
  if (inStock) products = products.filter((p) => (p.variants ?? []).some(purchasable))
  // Calculated prices are region-specific, so price sorting happens after retrieval. Available items come first.
  if (sort === "price_low" || sort === "price_high") products = [...products].sort((a, b) => (variantPrice(a).amount ?? 0) - (variantPrice(b).amount ?? 0))
  if (sort === "price_high") products.reverse()
  if (sort === "newest" || sort === "popular") products = [...products].sort((a, b) => Number((b.variants ?? []).some(purchasable)) - Number((a.variants ?? []).some(purchasable)))
  const qs = (extra: Record<string, string>) => {
    const v: Record<string, string> = { ...(q ? { q } : {}), ...(category ? { category } : {}), ...(sort !== "newest" ? { sort } : {}), ...(inStock ? { stock: "1" } : {}), ...extra }
    for (const k of Object.keys(v)) if (!v[k]) delete v[k]
    const str = new URLSearchParams(v).toString()
    return "/products" + (str ? `?${str}` : "")
  }
  const catName = category ? cats.find((k: any) => k.id === category) : null
  const heading = q ? `“${q}”` : catName ? loc(ctx.locale, catName.name, catName.name_ar) : ctx.t.shop
  const sorts: [string, string][] = [["newest", ctx.t.newest], ["price_low", ar ? "الأقل سعراً" : "Lowest price"], ["price_high", ar ? "الأعلى سعراً" : "Highest price"]]
  return c.html(
    <Layout ctx={ctx} title={`${heading} · ${localizedName(ctx)}`} description={tx(ctx.locale, ctx.site?.seo?.description) || ctx.tenant.content?.seo_description?.[ctx.locale]} canonical={`${ctx.origin}${category ? `/products?category=${category}` : "/products"}`}>
      <form action="/products" method="get" role="search" class="search-page" style="margin-top:12px">
        <label class="sr" for="pq">{ctx.t.search}</label>
        <input id="pq" name="q" type="search" list="sugg" value={q} placeholder={ar ? "ابحث عن منتج" : "Search products"} />
        {category ? <input type="hidden" name="category" value={category} /> : null}
        <Suggest id="sugg" items={sugg} />
      </form>
      <h1 style="margin:4px 0">{heading}</h1>
      <p class="small muted" style="margin:0">{fmt(ctx.t.results, products.length)}</p>
      <nav class="chips" aria-label={ctx.t.categories}>
        <a class={`chip ${category ? "" : "on"}`} href={qs({ category: "" })}>{ctx.t.all}</a>
        {cats.map((k: any) => <a class={`chip ${k.id === category ? "on" : ""}`} href={qs({ category: k.id })}>{loc(ctx.locale, k.name, k.name_ar)}</a>)}
      </nav>
      <div class="tools">
        <div class="sorts" role="group" aria-label={ctx.t.sort}>{sorts.map(([k, label]) => <a class={`chip ${sort === k ? "on" : ""}`} href={qs({ sort: k === "newest" ? "" : k })} aria-current={sort === k ? "true" : undefined}>{label}</a>)}</div>
        <a class={`chip ${inStock ? "on" : ""}`} href={qs({ stock: inStock ? "" : "1" })}>{ar ? "المتوفر فقط" : "In stock only"}</a>
      </div>
      {products.length ? <div class="grid">{products.map((p: any, i: number) => <ProductCard p={p} ctx={ctx} eager={i < 4} />)}</div>
        : <div class="notice">{ar ? "لا توجد منتجات مطابقة." : "No matching products."} <a href="/products">{ar ? "عرض الكل" : "See all products"}</a></div>}
    </Layout>
  )
})

app.get("/search", async (c) => {
  const { store, ctx } = await context(c)
  const [cats, sugg, fresh] = await Promise.all([store.categories().catch(() => []), suggestions(store, ctx), store.products(ctx.tenant.region_id, { limit: 8, order: "-created_at" }).catch(() => ({ products: [] }))])
  const recent = (getCookie(c, "fos_recent") ?? "").split("|").filter(Boolean).slice(0, 6)
  const ar = ctx.locale === "ar"
  return c.html(
    <Layout ctx={ctx} title={`${ctx.t.search} · ${localizedName(ctx)}`}>
      <form action="/products" method="get" role="search" class="search-page">
        <label class="sr" for="sq">{ctx.t.search}</label>
        <input id="sq" name="q" type="search" list="sugg" placeholder={ar ? "ابحث..." : "Search..."} autofocus />
        <Suggest id="sugg" items={sugg} />
      </form>
      {recent.length ? <><h2 class="sub">{ar ? "عمليات البحث الأخيرة" : "Recent searches"}</h2><div class="chips">{recent.map((r) => <a class="chip" href={`/products?q=${encodeURIComponent(r)}`}>{r}</a>)}</div></> : null}
      <h2 class="sub">{ar ? "تصفح الفئات" : "Browse categories"}</h2>
      <nav class="list-nav"><a href="/products">{ctx.t.all}<span aria-hidden="true">›</span></a>{cats.map((k: any) => <a href={`/products?category=${k.id}`}>{loc(ctx.locale, k.name, k.name_ar)}<span aria-hidden="true">›</span></a>)}</nav>
      {fresh.products?.length ? <><h2 class="sub">{ar ? "وصل حديثاً" : "New arrivals"}</h2><div class="rail">{fresh.products.map((p: any) => <ProductCard p={p} ctx={ctx} />)}</div></> : null}
    </Layout>
  )
})

app.get("/products/:handle", async (c) => {
  const { store, ctx } = await context(c)
  const handle = c.req.param("handle")
  const res = await store.products(ctx.tenant.region_id, { handle, limit: 1 })
  const p = res.products?.[0]
  if (!p) return errorPage(c, ctx, "404", 404)
  const ar = ctx.locale === "ar"
  const variants: any[] = p.variants ?? []
  const chosen = variants.find((v) => v.id === c.req.query("variant")) ?? variants.find(purchasable) ?? variants[0]
  const priceOf = (v: any) => ({ amount: v?.calculated_price?.calculated_amount ?? null, currency: v?.calculated_price?.currency_code ?? ctx.tenant.currency_code ?? "bhd" })
  const { amount, currency } = priceOf(chosen)
  const stock = stockOf(chosen)
  const title = loc(ctx.locale, p.title, p.metadata?.title_ar)
  const desc = loc(ctx.locale, p.description, p.metadata?.description_ar)
  const images = [...new Set([p.thumbnail, ...(p.images ?? []).map((i: any) => i.url)].filter(Boolean))] as string[]
  const vLabel = (v: any) => (v.options?.length ? v.options.map((o: any) => o.value).join(" / ") : v.title)
  const url = `${ctx.origin}/products/${p.handle}`
  const cat = p.categories?.[0]
  const soldOut = variants.length > 0 && !variants.some(purchasable)
  // Recently viewed (this browser only): newest first, at most 12 handles.
  const rv = (getCookie(c, "fos_rv") ?? "").split("|").filter((h) => h && h !== handle)
  setCookie(c, "fos_rv", [handle, ...rv].slice(0, 12).join("|"), { ...COOKIE, maxAge: 60 * 60 * 24 * 60 })
  const [delivery, relatedRes, recentRes, offline] = await Promise.all([
    store.deliveryOptions(),
    cat ? store.products(ctx.tenant.region_id, { category_id: cat.id, limit: 9 }).catch(() => ({ products: [] })) : Promise.resolve({ products: [] }),
    rv.length ? Promise.all(rv.slice(0, 6).map((h) => store.products(ctx.tenant.region_id, { handle: h, limit: 1 }).then((r: any) => r.products?.[0]).catch(() => null))) : Promise.resolve([]),
    store.offlineMethods(),
  ])
  const related = (relatedRes.products ?? []).filter((x: any) => x.id !== p.id).slice(0, 8)
  const recent = (recentRes as any[]).filter(Boolean)
  const policies = ctx.site?.policies ?? {}
  const brand = localizedName(ctx)
  const jsonLd = [
    {
      "@context": "https://schema.org", "@type": "Product", name: title, description: desc || undefined, sku: chosen?.sku ?? undefined, url,
      image: images.length ? images : undefined, brand: { "@type": "Brand", name: brand }, category: cat ? loc(ctx.locale, cat.name, cat.name_ar) : undefined,
      offers: variants.map((v) => ({ "@type": "Offer", sku: v.sku ?? undefined, priceCurrency: String(priceOf(v).currency).toUpperCase(), price: priceOf(v).amount, availability: purchasable(v) ? "https://schema.org/InStock" : "https://schema.org/OutOfStock", itemCondition: "https://schema.org/NewCondition", url: `${url}?variant=${v.id}`, seller: { "@type": "Organization", name: brand } })),
    },
    { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: brand, item: `${ctx.origin}/` }, ...(cat ? [{ "@type": "ListItem", position: 2, name: loc(ctx.locale, cat.name, cat.name_ar), item: `${ctx.origin}/products?category=${cat.id}` }] : []), { "@type": "ListItem", position: cat ? 3 : 2, name: title, item: url }] },
  ]
  ctx.ogType = "product"
  ;(ctx as any).ogImage = images[0] ?? null
  const fee = (o: any) => (Number(o.amount) > 0 ? money(Number(o.amount), o.currency_code, ctx.locale) : (ar ? "مجاني" : "Free"))
  const payNames = offline.filter((m) => m.method !== "cash_in_store").map((m) => (ar ? m.name_ar : m.name_en))
  return c.html(
    <Layout ctx={ctx} title={`${title} · ${brand}`} description={(desc || title).slice(0, 160)} jsonLd={jsonLd} canonical={url}>
      <div class="pdp">
        <div class="gallery-wrap">
          <div class="pgallery" aria-label={ar ? "الصور" : "Photos"}>{images.length ? images.map((u, i) => <figure id={`img-${i + 1}`}><Pic src={u} alt={i === 0 ? title : `${title} ${i + 1}`} eager={i === 0} sizes="(max-width: 760px) 100vw, 560px" />{images.length > 1 ? <figcaption>{i + 1} / {images.length}</figcaption> : null}</figure>) : <figure class="noimg" />}</div>
          {images.length > 1 ? <div class="thumbrow desk">{images.map((u, i) => <a href={`#img-${i + 1}`} aria-label={`${i + 1}`}><Pic src={u} alt="" sizes="64px" /></a>)}</div> : null}
        </div>
        <div class="pinfo">
          <nav class="small muted" aria-label={ar ? "المسار" : "Breadcrumb"}><a href="/products">{ctx.t.shop}</a>{cat ? <> › <a href={`/products?category=${cat.id}`}>{loc(ctx.locale, cat.name, cat.name_ar)}</a></> : null}</nav>
          <div class="row" style="justify-content:space-between;align-items:flex-start;flex-wrap:nowrap">
            <h1>{title}</h1>
            <form method="post" action="/account/wishlist"><input type="hidden" name="product_id" value={p.id} /><input type="hidden" name="back" value={`/products/${p.handle}`} /><button class="icon heart" type="submit" aria-label={ar ? "أضف إلى المفضلة" : "Save to wishlist"}>♡</button></form>
          </div>
          <div class="price big">{money(amount, currency, ctx.locale)}</div>
          <p><span class={`stockline${stock === 0 || soldOut ? " out" : stock !== null && stock <= 5 ? " low" : ""}`}>{soldOut || stock === 0 ? ctx.t.out_of_stock : stock !== null && stock <= 5 ? fmt(ctx.t.only_left, stock) : ctx.t.in_stock}</span></p>
          <form method="post" action="/cart/add" id="buy">
            <input type="hidden" name="back" value={`/products/${p.handle}`} />
            {variants.length > 1 ? (
              <fieldset class="opts">
                <legend>{ar ? "اختر" : "Choose option"}</legend>
                {variants.map((v) => <label class={purchasable(v) ? "" : "off"}><input type="radio" name="variant_id" value={v.id} checked={v.id === chosen?.id} disabled={!purchasable(v)} /><span>{vLabel(v)}</span></label>)}
              </fieldset>
            ) : <input type="hidden" name="variant_id" value={chosen?.id} />}
            <input type="hidden" name="quantity" value="1" />
            <div class="buybar">
              <button class="btn" type="submit" disabled={soldOut}>{soldOut ? (ar ? "نفدت الكمية" : "Sold out") : ctx.t.add_to_cart}</button>
              <button class="btn ghost" type="submit" name="buy_now" value="1" disabled={soldOut}>{ar ? "اشترِ الآن" : "Buy now"}</button>
            </div>
          </form>
          <ul class="meta-list">
            {desc ? <li><details open><summary>{ar ? "الوصف" : "Description"}</summary><div class="desc">{desc.split(/\n{2,}/).map((x) => <p>{x}</p>)}</div></details></li> : null}
            {delivery.length ? (
              <li><details open={!desc}><summary>{ar ? "التوصيل والاستلام" : "Delivery and pickup"}</summary>
                <ul class="plain">{delivery.map((o: any) => <li><strong>{(ar && o.name_ar) || o.name}</strong> · {fee(o)}{o.description ? <span class="small muted" style="display:block">{o.description}</span> : null}{o.pickup ? <span class="small muted" style="display:block">{[o.pickup.address, o.pickup.city, o.pickup.hours].filter(Boolean).join(" · ")}</span> : null}</li>)}</ul>
                {payNames.length ? <p class="small muted">{ar ? "طرق الدفع: " : "Payment: "}{payNames.join(" · ")}</p> : null}
              </details></li>
            ) : null}
            <li><details><summary>{ar ? "الاستبدال والإرجاع" : "Returns"}</summary><p class="small">{tx(ctx.locale, policies.returns) || (ar ? "تواصل مع المتجر بخصوص الإرجاع من صفحة طلبك." : "Request a return from your order page or contact the store.")} <a href="/policies#returns">{ar ? "السياسات" : "Policies"}</a></p></details></li>
            <li><details><summary>{ar ? "مشاركة" : "Share"}</summary>
              <div class="share">
                <a href={`https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}`} rel="noopener">WhatsApp</a>
                <a href={`https://x.com/intent/post?url=${encodeURIComponent(url)}&text=${encodeURIComponent(title)}`} rel="noopener">X</a>
                <a href={`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(url)}`}>{ctx.t.email}</a>
                <button type="button" data-share data-title={title} data-url={url}>{ar ? "مشاركة…" : "More…"}</button>
              </div>
            </details></li>
          </ul>
        </div>
      </div>
      {related.length ? <section class="block"><div class="sec-head"><h2>{ar ? "منتجات مشابهة" : "You may also like"}</h2></div><div class="rail">{related.map((x: any) => <ProductCard p={x} ctx={ctx} />)}</div></section> : null}
      {recent.length ? <section class="block"><div class="sec-head"><h2>{ar ? "شاهدتها مؤخراً" : "Recently viewed"}</h2></div><div class="rail">{recent.map((x: any) => <ProductCard p={x} ctx={ctx} />)}</div></section> : null}
    </Layout>
  )
})

/** Store policies (shipping, returns, privacy, terms): merchant text from the website, plus live delivery and payment facts. */
app.get("/policies", async (c) => {
  const { store, ctx } = await context(c)
  const ar = ctx.locale === "ar"
  const [delivery, offline] = await Promise.all([store.deliveryOptions(), store.offlineMethods()])
  const pol = ctx.site?.policies ?? {}
  const Block = ({ id, title, text, children }: any) => <section id={id} class="block text"><h2>{title}</h2>{text ? text.split(/\n{2,}/).map((x: string) => <p>{x}</p>) : null}{children}</section>
  return c.html(
    <Layout ctx={ctx} title={`${ar ? "السياسات" : "Policies"} · ${localizedName(ctx)}`}>
      <h1>{ar ? "السياسات" : "Store policies"}</h1>
      <Block id="shipping" title={ar ? "الشحن والتوصيل" : "Shipping and delivery"} text={tx(ctx.locale, pol.shipping)}>
        {delivery.length ? <ul class="plain">{delivery.map((o: any) => <li><strong>{(ar && o.name_ar) || o.name}</strong> · {Number(o.amount) > 0 ? money(Number(o.amount), o.currency_code, ctx.locale) : (ar ? "مجاني" : "Free")}{o.description ? ` · ${o.description}` : ""}</li>)}</ul> : null}
        {offline.length ? <p class="small muted">{ar ? "طرق الدفع المتاحة: " : "Payment methods: "}{offline.map((m) => (ar ? m.name_ar : m.name_en)).join(" · ")}</p> : null}
      </Block>
      <Block id="returns" title={ar ? "الاستبدال والإرجاع" : "Returns"} text={tx(ctx.locale, pol.returns) || (ar ? "يمكنك طلب الإرجاع أو الإلغاء من صفحة الطلب في حسابك، وسيتواصل معك المتجر." : "You can request a return or cancellation from the order page in your account; the store will contact you.")} />
      {pol.privacy ? <Block id="privacy" title={ar ? "الخصوصية" : "Privacy"} text={tx(ctx.locale, pol.privacy)} /> : <section id="privacy" class="block text"><h2>{ar ? "الخصوصية" : "Privacy"}</h2><p><a href="https://sedra.one/privacy">{ar ? "سياسة خصوصية سيدرا" : "Sedra privacy policy"}</a></p></section>}
      {pol.terms ? <Block id="terms" title={ar ? "الشروط" : "Terms"} text={tx(ctx.locale, pol.terms)} /> : null}
    </Layout>
  )
})

app.get("/contact", async (c) => {
  const { ctx } = await context(c)
  const ar = ctx.locale === "ar"
  const k = ctx.site?.contact ?? {}
  return c.html(
    <Layout ctx={ctx} title={`${ar ? "تواصل معنا" : "Contact us"} · ${localizedName(ctx)}`}>
      <h1>{ar ? "تواصل معنا" : "Contact us"}</h1>
      <div class="stack" style="max-width:520px">
        {k.whatsapp ? <a class="btn" href={`https://wa.me/${String(k.whatsapp).replace(/\D/g, "")}`} rel="noopener">WhatsApp</a> : null}
        {k.phone ? <a class="btn ghost" href={`tel:${String(k.phone).replace(/[^\d+]/g, "")}`}>{ar ? "اتصل" : "Call"} {k.phone}</a> : null}
        {k.email ? <a class="btn ghost" href={`mailto:${k.email}`}>{k.email}</a> : null}
        {k.address ? <p>{tx(ctx.locale, k.address)}</p> : null}
        {k.opening_hours ? <p class="muted">{tx(ctx.locale, k.opening_hours)}</p> : null}
        {!k.whatsapp && !k.phone && !k.email && !k.address ? <p class="muted">{ar ? "سيضيف المتجر وسائل التواصل قريباً." : "The store will add its contact details soon."}</p> : null}
        <a class="small" href="/policies">{ar ? "السياسات" : "Store policies"}</a>
      </div>
    </Layout>
  )
})

/**
 * Progressive enhancement (first-party, ~1 KB): add to cart without leaving the page, update the cart badge and
 * show a toast; share through the device's share sheet. Every action also works without JavaScript.
 */
const ENHANCE_JS = `(()=>{const d=document;function toast(t,h,l){let e=d.querySelector('.toast');if(!e){e=d.createElement('div');e.className='toast';e.setAttribute('role','status');d.body.appendChild(e)}e.innerHTML='';const s=d.createElement('span');s.textContent=t;e.appendChild(s);if(h){const a=d.createElement('a');a.href=h;a.textContent=l;e.appendChild(a)}clearTimeout(e._t);e._t=setTimeout(()=>e.remove(),3500)}
d.addEventListener('submit',async ev=>{const f=ev.target;if(!f.matches('form[data-add]'))return;ev.preventDefault();const b=f.querySelector('button[type=submit]');if(b)b.disabled=true;try{const r=await fetch(f.action,{method:'POST',body:new FormData(f),headers:{accept:'application/json'},credentials:'same-origin'});const j=await r.json();if(!r.ok)throw new Error(j.message||'');d.querySelectorAll('[data-cart-count]').forEach(x=>{x.textContent=j.count;x.hidden=!j.count});const sh=f.closest('details');if(sh)sh.open=false;toast(j.message,j.cart_url,j.view)}catch(e){toast(e.message||'Error')}finally{if(b)b.disabled=false}});
d.addEventListener('click',ev=>{const b=ev.target.closest('[data-share]');if(b&&navigator.share){ev.preventDefault();navigator.share({title:b.dataset.title,url:b.dataset.url}).catch(()=>{})}})})()`
app.get("/s.js", (c) => c.body(ENHANCE_JS, 200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=3600" }))

app.post("/cart/add", async (c) => {
  const { store, ctx } = await context(c)
  const f = await c.req.parseBody()
  const json = (c.req.header("accept") ?? "").includes("application/json")
  const ar = ctx.locale === "ar"
  const cart = await ensureCart(c, store, ctx.tenant.region_id)
  try {
    await store.addItem(cart.id, String(f.variant_id), Math.max(1, Math.min(20, Number(f.quantity) || 1)))
  } catch (e) {
    const msg = e instanceof StoreApiError ? e.message : ctx.t.error_generic
    return json ? c.json({ message: msg }, 400) : errorPage(c, ctx, msg, 400)
  }
  if (ctx.loggedIn) await store.customer("POST", "/account/cart", { cart_id: cart.id }).catch(() => undefined)
  if (json) {
    const fresh = await store.cart(cart.id).catch(() => null)
    const count = (fresh?.items ?? []).reduce((s: number, i: any) => s + Number(i.quantity), 0)
    return c.json({ count, message: ar ? "أُضيف إلى السلة" : "Added to cart", view: ar ? "عرض السلة" : "View cart", cart_url: `${c.env.BASE_PATH ?? ""}/cart` })
  }
  if (f.buy_now) return c.redirect("/checkout", 303)
  const back = String(f.back ?? "")
  if (back.startsWith("/") && !back.startsWith("//")) return c.redirect(back + (back.includes("?") ? "&" : "?") + "added=1", 303)
  return c.redirect("/cart", 303)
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
          <p class="small muted">{ctx.locale === "ar" ? "تُحسب رسوم التوصيل والضريبة عند إتمام الطلب." : "Delivery and tax are calculated at checkout."}</p>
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

app.get("/checkout", async (c) => {
  const { store, ctx } = await context(c)
  ctx.hideTabs = true
  const id = getCookie(c, "fos_cart")
  const cart = id ? await store.cart(id).catch(() => null) : null
  if (!cart?.items?.length) return c.redirect("/cart", 303)
  // Sign-in policy (enforced again by Core when the order is placed): the cart is kept and attached on sign-in.
  if (!ctx.loggedIn && (ctx.tenant.checkout?.sign_in_required || !c.req.query("guest") && !c.req.query("edit") && !stateOf(cart).name)) return c.redirect("/account/login?next=%2Fcheckout", 303)
  const ar = ctx.locale === "ar"
  const st = stateOf(cart)
  const edit = Number(c.req.query("edit") ?? 0)
  const [profile, saved, delivery, gatewaysAll, offlineAll] = await Promise.all([
    ctx.loggedIn ? store.customer("GET", "/account/profile").catch(() => null) : null,
    ctx.loggedIn ? store.customer("GET", "/account/addresses").catch(() => null) : null,
    store.deliveryOptions(), store.paymentProviders(), store.offlineMethods(),
  ])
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
      <div class="two co">
        <div>
          <Sec n={1} title={ar ? "العميل والتوصيل" : "Customer & delivery"} summary={done1 ? `${st.name} · ${cart.email} · ${st.mode === "pickup" ? (ar ? "استلام من المتجر" : "Store pickup") : (ar ? "توصيل" : "Delivery")}` : undefined}>
            <form method="post" action="/checkout/details" class="stack">
              {!ctx.loggedIn ? <p class="small">{ar ? "تتسوق كضيف." : "Checking out as a guest."} <a href="/account/login?next=%2Fcheckout">{ar ? "تسجيل الدخول" : "Sign in"}</a></p> : null}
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
  const delivery = await store.deliveryOptions()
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
      if (e instanceof StoreApiError && e.status === 401) return c.redirect("/account/login?next=%2Fcheckout", 303)
      const mismatch = /needs a (pickup|delivery) option|method_needs/i.test(String(e?.message ?? ""))
      return c.redirect(`/checkout?error=${encodeURIComponent(mismatch ? ctx.t.error_offline_mismatch : ctx.t.error_generic)}`, 303)
    }
  }
  if (!choice.startsWith("sandbox:")) {
    // Gateway payment: the provider's page takes the payment; Sedra confirms it server-side on return.
    const g = (await store.paymentProviders()).find((p) => p.id === choice && p.provider !== "sedra_sandbox")
    if (!g || (g.mode !== "live" && !sandboxCheckout(ctx))) return c.redirect(`/checkout?error=${encodeURIComponent(ctx.t.checkout_closed)}`, 303)
    try {
      if (g.mode !== "live" && ctx.tenant.demo_data === false && !ctx.tenant.is_test_business) await store.updateCart(id, { metadata: { sedra_test_checkout: true, test_checkout_via: "preview" } })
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
    // Mark controlled test orders on real merchants so staff and reports can tell them apart.
    if (ctx.tenant.demo_data === false && !ctx.tenant.is_test_business) await store.updateCart(id, { metadata: { sedra_test_checkout: true, test_checkout_via: "preview" } })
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

const authForm = (ctx: Ctx, mode: "login" | "register", err?: string) => (
  <Layout ctx={ctx} title={mode === "login" ? ctx.t.sign_in : ctx.t.register}>
    <section class="hero"><h1>{mode === "login" ? ctx.t.sign_in : ctx.t.register}</h1></section>
    {err ? <div class="alert">{err}</div> : null}
    <form class="panel" method="post" action={`/account/${mode}`} style="max-width:460px">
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
app.get("/account/register", async (c) => c.html(authForm((await context(c)).ctx, "register")))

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
    return c.redirect("/account", 303)
  } catch (e) {
    return c.html(authForm(ctx, "register", e instanceof StoreApiError ? e.message : ctx.t.error_generic), 400)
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
  return c.text(`User-agent: *\nAllow: /\nDisallow: ${p}/cart\nDisallow: ${p}/checkout\nDisallow: ${p}/account\nDisallow: ${p}/order/\nSitemap: ${b}/sitemap.xml\n`, 200, { "cache-control": "public, max-age=3600" })
})

async function allProducts(store: Store, ctx: Ctx) {
  const out: any[] = []
  for (let offset = 0; offset < 2000; offset += 100) {
    const r = await store.products(ctx.tenant.region_id, { limit: 100, offset })
    out.push(...(r.products ?? []))
    if ((r.products ?? []).length < 100) break
  }
  return out
}
const xmlEsc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;")

app.get("/sitemap.xml", async (c) => {
  const { store, ctx } = await context(c)
  const [products, cats] = await Promise.all([allProducts(store, ctx), store.categories().catch(() => [])])
  const pages = (ctx.site?.pages ?? []).map((p: any) => `/pages/${p.slug}`)
  const urls: { loc: string; lastmod?: string; image?: string }[] = [
    { loc: "/" }, { loc: "/products" }, { loc: "/policies" }, { loc: "/contact" }, ...pages.map((x: string) => ({ loc: x })),
    ...cats.map((k: any) => ({ loc: `/products?category=${k.id}` })),
    ...products.map((p: any) => ({ loc: `/products/${p.handle}`, lastmod: p.updated_at, image: p.thumbnail })),
  ]
  const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.map((u) => {
    const href = xmlEsc(ctx.origin + u.loc)
    const sep = u.loc.includes("?") ? "&amp;" : "?"
    return `<url><loc>${href}</loc>${u.lastmod ? `<lastmod>${new Date(u.lastmod).toISOString()}</lastmod>` : ""}<xhtml:link rel="alternate" hreflang="en" href="${href}${sep}lang=en"/><xhtml:link rel="alternate" hreflang="ar" href="${href}${sep}lang=ar"/>${u.image ? `<image:image><image:loc>${xmlEsc(u.image)}</image:loc></image:image>` : ""}</url>`
  }).join("")}</urlset>`
  return c.body(xml, 200, { "content-type": "application/xml", "cache-control": "public, max-age=3600" })
})

const feedOpts = (ctx: Ctx) => ({ origin: ctx.origin, brand: localizedName(ctx), locale: ctx.locale, currency: ctx.tenant.currency_code ?? "bhd" })
app.get("/feeds/google.xml", async (c) => {
  const { store, ctx } = await context(c)
  const items = feedItems(await allProducts(store, ctx), feedOpts(ctx))
  return c.body(googleFeed(items, { title: localizedName(ctx), origin: ctx.origin }), 200, { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=1800" })
})
app.get("/feeds/products.json", async (c) => {
  const { store, ctx } = await context(c)
  const items = feedItems(await allProducts(store, ctx), feedOpts(ctx))
  return c.json(acpFeed(items, { seller: localizedName(ctx), origin: ctx.origin, checkout: false }), 200, { "cache-control": "public, max-age=1800" })
})

/** llms.txt: a plain summary of the store for AI assistants and answer engines (GEO). */
app.get("/llms.txt", async (c) => {
  const { store, ctx } = await context(c)
  const [products, cats, delivery] = await Promise.all([allProducts(store, ctx), store.categories().catch(() => []), store.deliveryOptions()])
  const name = localizedName(ctx)
  const desc = tx("en", ctx.site?.seo?.description) || ctx.tenant.content?.seo_description?.en || ""
  const lines = [
    `# ${name}`, "", desc ? `> ${desc}` : `> Online store on Sedra.`, "",
    `- Website: ${ctx.origin}/`, `- Currency: ${String(ctx.tenant.currency_code ?? "bhd").toUpperCase()}`, `- Languages: English, Arabic`,
    delivery.length ? `- Delivery and pickup: ${delivery.map((o: any) => `${o.name} (${Number(o.amount) > 0 ? money(Number(o.amount), o.currency_code, "en") : "free"})`).join("; ")}` : "",
    `- Policies: ${ctx.origin}/policies`, `- Product feed: ${ctx.origin}/feeds/products.json`, `- Sitemap: ${ctx.origin}/sitemap.xml`, "",
    "## Categories", ...cats.map((k: any) => `- [${k.name}](${ctx.origin}/products?category=${k.id})`), "",
    "## Products", ...products.slice(0, 200).map((p: any) => { const pr = variantPrice(p); const avail = (p.variants ?? []).some(purchasable); return `- [${p.title}](${ctx.origin}/products/${p.handle}): ${money(pr.amount, pr.currency, "en")}${avail ? "" : " (out of stock)"}` }),
  ].filter((x) => x !== null)
  return c.text(lines.join("\n") + "\n", 200, { "cache-control": "public, max-age=3600" })
})

app.get("/health", (c) => c.json({ service: "sedra-storefront", ok: true }))

app.onError((err, c) => {
  console.error(err)
  return c.text("Something went wrong / حدث خطأ", 500)
})

export default {
  async fetch(req: Request, env: Env, ctx: any) {
    return (await handleAddress(app, req, env, ctx)) ?? app.fetch(req, env, ctx)
  },
}
