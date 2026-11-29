import { Hono } from "hono"
import type { Context } from "hono"
import { getCookie, setCookie, deleteCookie } from "hono/cookie"
import { secureHeaders } from "hono/secure-headers"
import { Store, StoreApiError, type Env } from "./medusa"
import { handleAddress } from "./address"
import { t, loc, money, fmt, type Locale } from "./i18n"
import { Layout, ProductCard, Totals, variantPrice, type Ctx } from "./views"
import { Sections, collectionsOf, localizedName, tx } from "./site"
import { storeAccountRoutes, addressLine } from "./account"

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
  const ctx: Ctx = { tenant, locale, t: t(locale), path: url.pathname + url.search, cartCount, loggedIn: !!getCookie(c, "fos_ct"), origin: siteOrigin(c, tenant), site: site?.config ?? null, preview: site?.mode === "preview" }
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
  const jsonLd = isHome ? { "@context": "https://schema.org", "@type": "Store", name: localizedName(ctx), url: ctx.origin, ...(s.branding?.logo_url ? { logo: s.branding.logo_url } : {}), ...(s.contact?.phone ? { telephone: s.contact.phone } : {}), ...(s.contact?.email ? { email: s.contact.email } : {}), currenciesAccepted: String(ctx.tenant.currency_code ?? "bhd").toUpperCase(), sameAs: (s.social ?? []).map((x: any) => x.url) } : undefined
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

app.get("/products", async (c) => {
  const { store, ctx } = await context(c)
  const q = (c.req.query("q") ?? "").slice(0, 100)
  const category = c.req.query("category") ?? ""
  const sort = c.req.query("sort") ?? "newest"
  const [cats, res] = await Promise.all([store.categories(), store.products(ctx.tenant.region_id, { q: q || undefined, category_id: category || undefined, limit: 48 })])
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

app.get("/products/:handle", async (c) => {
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
  return c.html(
    <Layout ctx={ctx} title={`${title} · ${ctx.tenant.name}`} description={desc} jsonLd={jsonLd} canonical={url}>
      <div class="pdp">
        <div>
          <div class="img">{images[0] ? <img src={images[0]} alt={title} width="600" height="600" /> : null}</div>
          {images.length > 1 ? <div class="thumbs">{images.slice(1, 9).map((u) => <a href={u} rel="noopener"><img src={u} alt="" loading="lazy" width="72" height="72" /></a>)}</div> : null}
        </div>
        <div>
          <a class="small muted" href={cat ? `/products?category=${cat.id}` : "/products"}>{cat ? loc(ctx.locale, cat.name, cat.name_ar) : ctx.t.back}</a>
          <h1>{title}</h1>
          <div class="price">{money(amount, currency, ctx.locale)}</div>
          <p>{desc}</p>
          <p class="small muted">{stock > 0 ? (stock <= 5 ? fmt(ctx.t.only_left, stock) : ctx.t.in_stock) : ctx.t.out_of_stock}</p>
          <form method="post" action="/cart/add" class="row" style="flex-wrap:wrap">
            {variants.length > 1 ? (
              <fieldset class="variants">
                <legend class="sr">{ctx.locale === "ar" ? "اختر" : "Choose"}</legend>
                {variants.map((v) => (
                  <label>
                    <input type="radio" name="variant_id" value={v.id} checked={v.id === chosen?.id} disabled={stockOf(v) <= 0} />
                    {vLabel(v)} · {money(priceOf(v).amount, priceOf(v).currency, ctx.locale)}{stockOf(v) <= 0 ? ` (${ctx.t.out_of_stock})` : ""}
                  </label>
                ))}
              </fieldset>
            ) : <input type="hidden" name="variant_id" value={chosen?.id} />}
            <label class="sr" for="qty">{ctx.t.quantity}</label>
            <input id="qty" class="qty" type="number" name="quantity" min="1" max={String(Math.max(1, Math.min(stock, 20)))} value="1" />
            <button class="btn" type="submit" disabled={variants.every((v) => stockOf(v) <= 0)}>{ctx.t.add_to_cart}</button>
          </form>
          <form method="post" action="/account/wishlist" style="margin-top:10px"><input type="hidden" name="product_id" value={p.id} /><input type="hidden" name="back" value={`/products/${p.handle}`} /><button class="btn ghost" type="submit">♡ {ctx.locale === "ar" ? "أضف إلى المفضلة" : "Save to wishlist"}</button></form>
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
                  <form method="post" action="/cart/update" class="row">
                    <input type="hidden" name="line_id" value={i.id} />
                    <label class="sr" for={`q-${i.id}`}>{ctx.t.quantity}</label>
                    <input id={`q-${i.id}`} class="qty" type="number" name="quantity" min="0" max="20" value={String(i.quantity)} />
                    <button class="btn ghost" type="submit">{ctx.t.update}</button>
                  </form>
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
          <a class="btn" style="width:100%;margin-top:16px" href="/checkout">{ctx.t.checkout}</a>
        </div>
      </div>
    </Layout>
  )
})

app.get("/checkout", async (c) => {
  const { store, ctx } = await context(c)
  const id = getCookie(c, "fos_cart")
  const cart = id ? await store.cart(id).catch(() => null) : null
  if (!cart?.items?.length) return c.redirect("/cart", 303)
  // Signed-in customers: known details are filled in and saved addresses can be picked (guests still check out freely).
  const [profile, saved] = ctx.loggedIn ? await Promise.all([store.customer("GET", "/account/profile").catch(() => null), store.customer("GET", "/account/addresses").catch(() => null)]) : [null, null]
  const savedAddresses: any[] = saved?.addresses ?? []
  const def = savedAddresses.find((x) => x.is_default) ?? savedAddresses[0]
  const a = cart.shipping_address?.address_1 ? cart.shipping_address : def ? { first_name: def.first_name ?? profile?.first_name, last_name: def.last_name ?? profile?.last_name, address_1: addressLine({ ...def, label: null }), city: def.city, phone: def.phone ?? profile?.phone } : profile ? { first_name: profile.first_name, last_name: profile.last_name, phone: profile.phone } : null
  const knownEmail = cart.email ?? profile?.email ?? ""
  const hasAddress = !!(cart.shipping_address?.address_1 && cart.email)
  const options = hasAddress ? await store.shippingOptions(cart.id) : []
  // Gateways: live accounts are offered to everyone; sandbox accounts only in a controlled test checkout.
  const gateways = (await store.paymentProviders()).filter((p) => p.provider !== "sedra_sandbox" && (p.mode === "live" || sandboxCheckout(ctx)))
  // Offline methods the business enabled (validated again on the server when the order is placed).
  const offline = hasAddress ? await store.offlineMethods() : []
  const err = c.req.query("error")
  return c.html(
    <Layout ctx={ctx} title={`${ctx.t.checkout} · ${ctx.tenant.name}`}>
      <section class="hero"><h1>{ctx.t.checkout}</h1></section>
      {err ? <div class="alert">{err}</div> : null}
      <div class="two">
        <div>
          {savedAddresses.length ? (
            <form class="panel" method="post" action="/checkout/address">
              <h2>{ctx.locale === "ar" ? "عناويني المحفوظة" : "My saved addresses"}</h2>
              <input type="hidden" name="email" value={knownEmail} />
              {savedAddresses.map((x, i) => <label class="opt"><input type="radio" name="saved_address_id" value={x.id} checked={i === 0 ? true : undefined} /> <span class="grow">{addressLine(x)}</span></label>)}
              <div class="row" style="margin-top:12px"><button class="btn" type="submit">{ctx.t.save_continue}</button><a class="small" href="/account/addresses">{ctx.locale === "ar" ? "إدارة العناوين" : "Manage addresses"}</a></div>
            </form>
          ) : null}
          <form class="panel" method="post" action="/checkout/address">
            <h2>{savedAddresses.length ? (ctx.locale === "ar" ? "أو عنوان جديد" : "Or a new address") : ctx.t.delivery_details}</h2>
            {!ctx.loggedIn ? <p class="small muted"><a href="/account/login?next=%2Fcheckout">{ctx.locale === "ar" ? "سجّل الدخول" : "Sign in"}</a> {ctx.locale === "ar" ? "لملء بياناتك تلقائيًا، أو تابع كضيف." : "to fill in your details, or continue as a guest."}</p> : null}
            <div class="form-grid">
              <div class="full"><label for="email">{ctx.t.email}</label><input id="email" name="email" type="email" required autocomplete="email" value={knownEmail} /></div>
              <div><label for="fn">{ctx.t.first_name}</label><input id="fn" name="first_name" required autocomplete="given-name" value={a?.first_name ?? ""} /></div>
              <div><label for="ln">{ctx.t.last_name}</label><input id="ln" name="last_name" required autocomplete="family-name" value={a?.last_name ?? ""} /></div>
              <div class="full"><label for="a1">{ctx.t.address}</label><input id="a1" name="address_1" required autocomplete="address-line1" value={a?.address_1 ?? ""} /></div>
              <div><label for="city">{ctx.t.city}</label><input id="city" name="city" required autocomplete="address-level2" value={a?.city ?? "Manama"} /></div>
              <div><label for="ph">{ctx.t.phone}</label><input id="ph" name="phone" type="tel" autocomplete="tel" value={a?.phone ?? "+973"} /></div>
            </div>
            <button class="btn" style="margin-top:16px" type="submit">{ctx.t.save_continue}</button>
          </form>
          {hasAddress ? (
            <form class="panel" method="post" action="/checkout/complete">
              <h2>{ctx.t.delivery_method}</h2>
              {options.map((o: any, idx: number) => (
                <label class="opt"><input type="radio" name="option_id" value={o.id} checked={idx === 0} required /> <span class="grow">{(ctx.locale === "ar" && o.data?.name_ar) || o.name}{o.data?.pickup ? <span class="small muted" style="display:block">{[o.data.pickup.name, o.data.pickup.address, o.data.pickup.city, o.data.pickup.hours].filter(Boolean).join(" · ")}</span> : null}</span> <span class="price">{money(Number(o.calculated_price?.calculated_amount ?? o.amount ?? 0), cart.currency_code, ctx.locale)}</span></label>
              ))}
              <h2>{ctx.t.payment}</h2>
              {gateways.length || offline.length || sandboxCheckout(ctx) ? (
                <>
                  {offline.map((m, idx) => (
                    <label class="opt"><input type="radio" name="provider" value={`offline:${m.method}`} checked={!gateways.length && !sandboxCheckout(ctx) && idx === 0} />{" "}
                      <span class="grow">{ctx.locale === "ar" ? m.name_ar : m.name_en}{m.applies_to !== "any" ? <span class="small muted"> ({m.applies_to === "pickup" ? ctx.t.offline_pickup_only : ctx.t.offline_delivery_only})</span> : null}
                        {(ctx.locale === "ar" ? m.instructions_ar : m.instructions_en) ? <span class="small muted" style="display:block">{ctx.locale === "ar" ? m.instructions_ar : m.instructions_en}</span> : null}
                      </span>
                    </label>
                  ))}
                  {offline.length ? <p class="small muted">{ctx.t.pay_on_receipt}</p> : null}
                  {sandboxCheckout(ctx) ? <p class="small muted">{ctx.tenant.demo_data === false ? ctx.t.test_checkout : ctx.t.sandbox_note}</p> : null}
                  {gateways.map((g, idx) => (
                    <label class="opt"><input type="radio" name="provider" value={g.id} checked={idx === 0} /> {g.name}{g.mode === "sandbox" ? ` (${ctx.locale === "ar" ? "تجريبي" : "test"})` : ""}</label>
                  ))}
                  {sandboxCheckout(ctx) ? (
                    <>
                      <label class="opt"><input type="radio" name="provider" value="sandbox:success" checked={!gateways.length} /> {ctx.t.scenario_success}</label>
                      <label class="opt"><input type="radio" name="provider" value="sandbox:decline" /> {ctx.t.scenario_decline}</label>
                    </>
                  ) : null}
                  <button class="btn accent" style="width:100%;margin-top:12px" type="submit">{ctx.t.place_order}</button>
                </>
              ) : <div class="alert info">{ctx.t.checkout_closed}</div>}
            </form>
          ) : null}
        </div>
        <div class="panel"><Totals o={cart} ctx={ctx} /></div>
      </div>
    </Layout>
  )
})

app.post("/checkout/address", async (c) => {
  const { store, ctx } = await context(c)
  const id = getCookie(c, "fos_cart")
  if (!id) return c.redirect("/cart", 303)
  const f = await c.req.parseBody()
  const s = (k: string, n = 120) => String(f[k] ?? "").trim().slice(0, n)
  let addr: any = { first_name: s("first_name"), last_name: s("last_name"), address_1: s("address_1", 200), city: s("city"), phone: s("phone", 30), country_code: "bh" }
  if (f.saved_address_id && ctx.loggedIn) {
    const x = ((await store.customer("GET", "/account/addresses").catch(() => null))?.addresses ?? []).find((y: any) => y.id === String(f.saved_address_id))
    const prof = await store.customer("GET", "/account/profile").catch(() => null)
    if (x) addr = { first_name: x.first_name ?? prof?.first_name ?? "", last_name: x.last_name ?? prof?.last_name ?? "", address_1: addressLine({ ...x, label: null }).slice(0, 200), address_2: x.instructions ?? undefined, city: x.city ?? x.area ?? "", phone: x.phone ?? prof?.phone ?? "", country_code: x.country_code ?? "bh", postal_code: x.postal_code ?? undefined }
  }
  try {
    await store.updateCart(id, { email: s("email", 200), shipping_address: addr, billing_address: addr })
  } catch (e) {
    return c.redirect(`/checkout?error=${encodeURIComponent(e instanceof StoreApiError ? e.message : ctx.t.error_generic)}`, 303)
  }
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
      <div class="alert ok">{pay ? ctx.t.awaiting_payment : ctx.t.order_placed}</div>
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
    return (await handleAddress(app, req, env, ctx)) ?? app.fetch(req, env, ctx)
  },
}
