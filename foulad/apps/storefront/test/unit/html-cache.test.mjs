/**
 * Anonymous HTML cache (AR-03 phase B). Offline: the Worker is bundled with esbuild, Core is a stubbed fetch and the
 * Workers Cache API is a fake `caches.default`.
 *   node --test test/unit/html-cache.test.mjs
 */
import test, { before, after, beforeEach } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL, fileURLToPath } from "node:url"
import { build } from "esbuild"

const ON = { MEDUSA_URL: "http://backend.test", PUBLISHABLE_KEY: "pk_a", HTML_CACHE: "1" }
const ADDR = { ...ON, PUBLISHABLE_KEY: "", ROOT_HOST: "sedra.one" }
let dir, gen = 0, workerFile, htmlFile, cookieAppFile
const realFetch = globalThis.fetch
const realNow = Date.now

const bundle = async (entry, name) => {
  const out = join(dir, `${name}.mjs`)
  await build({
    entryPoints: [fileURLToPath(new URL(`../../src/${entry}`, import.meta.url))],
    bundle: true, format: "esm", platform: "neutral", target: "es2022", outfile: out, logLevel: "silent",
    jsx: "automatic", jsxImportSource: "hono/jsx", mainFields: ["module", "main"], conditions: ["workerd", "worker", "import"],
  })
  return out
}
const fresh = async (file) => import(pathToFileURL(file).href + "?g=" + gen++)

class FakeCache {
  constructor() { this.store = new Map(); this.puts = [] }
  async match(key) { const e = this.store.get(String(key)); return e ? new Response(e.body, { headers: e.headers }) : undefined }
  async put(key, res) {
    const body = await res.text()
    this.puts.push({ key: String(key), body })
    this.store.set(String(key), { body, headers: Object.fromEntries(res.headers) })
  }
  htmlPuts() { return this.puts.filter((p) => p.key.includes("/__sedra-html/")) }
}

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "storefront-html-test-"))
  workerFile = await bundle("index.tsx", "worker")
  htmlFile = await bundle("html-cache.ts", "html")
  // A minimal app behind the real middleware: one allow-listed page sets a cookie, one does not.
  const entry = join(dir, "cookie-app.ts")
  writeFileSync(entry, `
    import { Hono } from "hono"
    import { setCookie } from "hono/cookie"
    import { htmlCache } from ${JSON.stringify(fileURLToPath(new URL("../../src/html-cache.ts", import.meta.url)))}
    const app = new Hono()
    app.use("*", htmlCache({ store: () => ({ tenant: async () => ({ cache_version: "v1" }) }), refetch: (r, e, x) => app.fetch(r, e, x) }))
    app.get("/", (c) => { setCookie(c, "fos_recent", "tea", { path: "/" }); return c.html("<p>sets a cookie</p>") })
    app.get("/products", (c) => c.html("<p>no cookie</p>"))
    export default app
  `)
  const out = join(dir, "cookie-app.mjs")
  await build({ entryPoints: [entry], bundle: true, format: "esm", platform: "neutral", target: "es2022", outfile: out, logLevel: "silent", mainFields: ["module", "main"], conditions: ["workerd", "worker", "import"], nodePaths: [fileURLToPath(new URL("../../node_modules", import.meta.url))] })
  cookieAppFile = out
  globalThis.HTMLRewriter = class { on() { return this } transform(r) { return r } }
})
after(() => {
  globalThis.fetch = realFetch
  Date.now = realNow
  delete globalThis.caches
  if (dir) rmSync(dir, { recursive: true, force: true })
})

let cache, log, state
beforeEach(() => {
  cache = new FakeCache()
  globalThis.caches = { default: cache }
  Date.now = realNow
  log = []
  state = { version: "v1", price: 2, tenantHeaders: {}, fail: {} }
})

const json = (b, init = {}) => new Response(JSON.stringify(b), { status: init.status ?? 200, headers: { "content-type": "application/json", ...(init.headers ?? {}) } })

/** Core stub: per-business data keyed by publishable key; `state` drives the version, price and failures. */
function core() {
  globalThis.fetch = async (input, init = {}) => {
    const u = new URL(typeof input === "string" ? input : input.url)
    const pk = (init.headers ?? {})["x-publishable-api-key"] ?? ""
    log.push({ path: u.pathname, pk, query: u.search })
    if (state.fail[u.pathname]) return json({ message: "down" }, { status: state.fail[u.pathname] })
    if (u.pathname === "/store/sedra/tenant") return json({ tenant: { name: `Shop ${pk}`, default_locale: "en", region_id: `reg_${pk}`, currency_code: "bhd", cache_version: state.version } }, { headers: state.tenantHeaders })
    if (u.pathname === "/store/sedra/site") return json({ site: null })
    if (u.pathname === "/store/sedra/categories") return json({ product_categories: [] })
    if (u.pathname === "/store/sedra/delivery-options") return json({ options: [] })
    if (u.pathname === "/store/sedra/payment-providers") return json({ payment_providers: [], offline_methods: [] })
    if (u.pathname === "/store/products") {
      const p = { id: "prod_1", title: `Tea ${pk}`, handle: u.searchParams.get("handle") ?? "tea", variants: [{ id: "var_1", calculated_price: { calculated_amount: state.price, currency_code: "bhd" }, manage_inventory: false }] }
      return json({ products: [p], count: 1 })
    }
    if (u.pathname.startsWith("/store/carts/")) return json({ cart: { id: "cart_1", items: [{ id: "li_1", quantity: 1, unit_price: 2, title: "Secret cart line" }], currency_code: "bhd", metadata: {} } })
    if (u.pathname === "/sedra/sites/resolve") {
      const a = u.searchParams.get("address")
      return a === "shop" || a === "other" ? json({ publishable_key: `pk_${a}`, address: a, redirect_to: null }) : json(null, { status: 404 })
    }
    return json({})
  }
}

const ctxStub = () => { const waits = []; return { waits, waitUntil: (p) => waits.push(p), passThroughOnException() {} } }
async function get(w, path, { env = ON, cookie, host = "store.test" } = {}) {
  const ctx = ctxStub()
  const res = await w.fetch(new Request(`https://${host}${path}`, { headers: cookie ? { cookie } : {} }), env, ctx)
  const body = await res.text()
  await Promise.allSettled(ctx.waits)
  return { res, body, html: /html;desc="([a-z-]+)"/.exec(res.headers.get("server-timing") ?? "")?.[1] ?? null }
}
const productCalls = () => log.filter((x) => x.path === "/store/products").length

// ---------- request rules ----------

test("only anonymous GETs of allow-listed public pages with allow-listed parameters are cacheable", async () => {
  const h = await fresh(htmlFile)
  const ok = (path, search = "", cookie = null) => h.classifyRequest("GET", path, search, cookie, null).cacheable
  for (const p of ["/", "/products", "/products/tea", "/pages/about", "/search"]) assert.ok(ok(p), p)
  assert.ok(ok("/products", "?category=pcat_01ABC&lang=ar&sort=price_low"))
  assert.ok(ok("/products/tea", "?variant=variant_01ABC"))
  assert.ok(ok("/", "", "fos_lang=ar; __cf_bm=abc"), "language and Cloudflare bot cookies are neutral")
  // Never: account, cart, checkout, order status, sign-in, language switch, sitemap, anything unknown.
  for (const p of ["/cart", "/checkout", "/checkout/return", "/account", "/account/login", "/account/orders/o_1", "/order/o_1", "/lang/ar", "/sitemap.xml", "/robots.txt", "/health", "/products/tea/extra"]) assert.equal(ok(p), false, p)
  // Never with a personal or unknown cookie.
  for (const c of ["fos_cart=cart_1", "fos_ct=tok", "fos_preview=tok_1234567890", "sedra_ct=tok", "fos_recent=tea", "fos_last_order=o_1", "session=x", "fos_lang=xx", "fos_lang=ar; fos_cart=c"]) assert.equal(ok("/", "", c), false, c)
  // Never with search, preview, tracking, error or duplicate parameters.
  for (const q of ["?q=tea", "?preview=tok_1234567890", "?utm_source=x", "?error=promo", "?lang=ar&lang=en", "?lang=xx", "?next=/x", "?cart_id=c"]) assert.equal(ok("/products", q), false, q)
  // Values are checked: sort is one of three, category and variant are ids (no unbounded key space).
  for (const q of ["?sort=cheapest", "?sort=", "?category=../x", "?category=c1", "?category=" + "a".repeat(300)]) assert.equal(ok("/products", q), false, q)
  for (const q of ["?variant=x", "?variant=variant_<script>"]) assert.equal(ok("/products/tea", q), false, q)
  assert.equal(h.classifyRequest("POST", "/", "", null, null).cacheable, false)
  assert.equal(h.classifyRequest("HEAD", "/", "", null, null).cacheable, false)
  assert.equal(h.classifyRequest("GET", "/", "", null, "Bearer x").cacheable, false)
  // Only the canonical spelling is cacheable (sorted, standard encoding): no unlimited keys from equivalent spellings.
  assert.equal(h.classifyRequest("GET", "/products", "?category=pcat_1&sort=newest", null, null).query, "category=pcat_1&sort=newest")
  for (const q of ["?sort=newest&category=pcat_1", "?lang=en&&&", "?lang=en&", "?&lang=en", "?%6Cang=en", "?lang=%65n", "?lang=en=", "?lang"]) {
    const v = h.classifyRequest("GET", "/products", q, null, null)
    assert.equal(v.cacheable, false, q)
  }
})

test("keys separate hosts, addresses, paths, queries, locales, currencies, builds, versions and businesses", async () => {
  const h = await fresh(htmlFile)
  const base = { scheme: "https:", host: "a.test", port: "", base: "", path: "/products/tea", query: "", locale: "default", currency: "default", build: "b1", version: "v1", pk: "pk_a" }
  const k = h.htmlCanonicalKey(base)
  for (const v of [{ scheme: "http:" }, { port: "8443" }, { host: "b.test" }, { base: "/shop" }, { path: "/products/coffee" }, { query: "lang=ar" }, { locale: "ar" }, { currency: "sar" }, { build: "b2" }, { version: "v2" }, { pk: "pk_b" }]) {
    assert.notEqual(h.htmlCanonicalKey({ ...base, ...v }), k, JSON.stringify(v))
  }
  assert.match(await h.htmlKeyUrl(base), /^https:\/\/a\.test\/__sedra-html\/v1\/[0-9a-f]{64}$/)
})

test("responses with Set-Cookie, non-200 or non-HTML are never stored", async () => {
  const h = await fresh(htmlFile)
  assert.equal(h.storableResponse(new Response("<p>x</p>", { headers: { "content-type": "text/html", "set-cookie": "a=b" } })), false)
  assert.equal(h.storableResponse(new Response("<p>x</p>", { status: 404, headers: { "content-type": "text/html" } })), false)
  assert.equal(h.storableResponse(new Response("<p>x</p>", { status: 503, headers: { "content-type": "text/html" } })), false)
  assert.equal(h.storableResponse(new Response("{}", { headers: { "content-type": "application/json" } })), false)
  assert.equal(h.storableResponse(new Response("<p>x</p>", { headers: { "content-type": "text/html; charset=UTF-8" } })), true)
})

// ---------- worker behaviour ----------

test("off unless HTML_CACHE=1 (kill switch), and EDGE_CACHE=0 also turns it off", async () => {
  core()
  const w = (await fresh(workerFile)).default
  for (const env of [{ ...ON, HTML_CACHE: undefined }, { ...ON, EDGE_CACHE: "0" }]) {
    const r = await get(w, "/products/tea", { env })
    assert.equal(r.res.status, 200)
    assert.equal(r.html, null)
  }
  assert.equal(cache.htmlPuts().length, 0)
})

test("second anonymous view is a hit: no Core product read, no render; shoppers still get private, no-store and Vary: Cookie", async () => {
  core()
  const w = (await fresh(workerFile)).default
  const a = await get(w, "/products/tea")
  assert.equal(a.html, "miss")
  const n = productCalls()
  const b = await get(w, "/products/tea")
  assert.equal(b.html, "hit")
  assert.equal(productCalls(), n)
  assert.equal(b.body, a.body)
  assert.equal(b.res.headers.get("cache-control"), "private, no-store")
  assert.match(b.res.headers.get("vary") ?? "", /Cookie/)
  assert.match(b.res.headers.get("content-security-policy") ?? "", /script-src 'none'/, "security headers are added to hits too")
  assert.equal(b.res.headers.get("set-cookie"), null)
})

test("no caching with any personal cookie: cart, customer, preview, central account, recent searches", async () => {
  core()
  const w = (await fresh(workerFile)).default
  for (const cookie of ["fos_cart=cart_1", "fos_ct=tok_customer", "sedra_ct=tok", "fos_recent=tea", "fos_preview=tok_1234567890"]) {
    const r = await get(w, "/products/tea", { cookie })
    assert.equal(r.html, "bypass", cookie)
  }
  assert.equal(cache.htmlPuts().length, 0)
  // A cached anonymous page is never served to a shopper with a cart.
  await get(w, "/products/tea")
  const withCart = await get(w, "/products/tea", { cookie: "fos_cart=cart_1" })
  assert.equal(withCart.html, "bypass")
})

test("cart, checkout, account, order status and search results are never cached", async () => {
  core()
  const w = (await fresh(workerFile)).default
  for (const p of ["/cart", "/checkout", "/account/login", "/order/order_1", "/products?q=tea", "/lang/ar?next=/"]) {
    await get(w, p)
    await get(w, p)
  }
  assert.equal(cache.htmlPuts().length, 0)
  assert.ok(!cache.puts.some((p) => /Secret cart line/.test(p.body)))
})

test("isolation: hosts, addresses, locales and businesses each get their own page", async () => {
  core()
  const w = (await fresh(workerFile)).default
  await get(w, "/products/tea", { host: "a.test" })
  const b = await get(w, "/products/tea", { host: "b.test", env: { ...ON, PUBLISHABLE_KEY: "pk_b" } })
  assert.equal(b.html, "miss")
  assert.match(b.body, /Tea pk_b/)
  assert.doesNotMatch(b.body, /pk_a/)
  // Same origin, two addresses (sedra.one/<address>): separate pages, each with its own business.
  const s1 = await get(w, "/shop/products/tea", { env: ADDR, host: "sedra.one" })
  const s2 = await get(w, "/other/products/tea", { env: ADDR, host: "sedra.one" })
  assert.equal(s2.html, "miss")
  assert.match(s1.body, /Tea pk_shop/)
  assert.match(s2.body, /Tea pk_other/)
  assert.doesNotMatch(s2.body, /pk_shop/)
  // Locale by query and by cookie: separate entries, and the Arabic page is never served for English.
  const en = await get(w, "/products/tea?lang=en")
  const ar = await get(w, "/products/tea?lang=ar")
  assert.equal(ar.html, "miss")
  assert.match(ar.body, /dir="rtl"/)
  assert.doesNotMatch(en.body, /dir="rtl"/)
  const arCookie = await get(w, "/products/tea", { cookie: "fos_lang=ar" })
  assert.equal(arCookie.html, "miss")
  assert.match(arCookie.body, /dir="rtl"/)
  assert.equal((await get(w, "/products/tea", { cookie: "fos_lang=ar" })).html, "hit")
  assert.doesNotMatch((await get(w, "/products/tea")).body, /dir="rtl"/)
})

test("invalidation: a new Core cache_version gives a new page at once; without it the old page stays until its TTL", async () => {
  core()
  state.tenantHeaders = { "cache-control": "private, max-age=60" } // tenant kept per isolate only, as without Core's opt-in
  let w = (await fresh(workerFile)).default
  const first = await get(w, "/products/tea")
  assert.match(first.body, /2\.000/)
  w = (await fresh(workerFile)).default // another isolate, same data centre cache
  assert.equal((await get(w, "/products/tea")).html, "hit")
  // Price change in Core: the version stamp changes with it.
  state.price = 3; state.version = "v2"
  w = (await fresh(workerFile)).default
  const after = await get(w, "/products/tea")
  assert.equal(after.html, "miss")
  assert.match(after.body, /3\.000/)
  assert.doesNotMatch(after.body, /2\.000/)
  // No version stamp: never cached.
  state.version = null
  w = (await fresh(workerFile)).default
  const nov = await get(w, "/products/tea")
  assert.equal(nov.html, "bypass")
  assert.match(nov.res.headers.get("server-timing"), /html;desc="bypass"/)
})

test("a new deploy (version metadata id) starts a fresh HTML cache", async () => {
  core()
  const w = (await fresh(workerFile)).default
  await get(w, "/products/tea", { env: { ...ON, CF_VERSION_METADATA: { id: "deploy-1" } } })
  assert.equal((await get(w, "/products/tea", { env: { ...ON, CF_VERSION_METADATA: { id: "deploy-1" } } })).html, "hit")
  assert.equal((await get(w, "/products/tea", { env: { ...ON, CF_VERSION_METADATA: { id: "deploy-2" } } })).html, "miss")
})

test("after the fresh window the stored page is served once while it refreshes in the background", async () => {
  core()
  const w = (await fresh(workerFile)).default
  await get(w, "/products/tea")
  const puts = cache.htmlPuts().length
  const t = realNow() + 40_000
  Date.now = () => t
  const r = await get(w, "/products/tea")
  assert.equal(r.html, "stale")
  assert.equal(cache.htmlPuts().length, puts + 1, "background refresh stored a new page")
  assert.equal((await get(w, "/products/tea")).html, "hit")
})

test("Core failing while a page is rendered: the last anonymous page is served instead of an error", async () => {
  core()
  const w = (await fresh(workerFile)).default
  const ok = await get(w, "/products/tea")
  const t = realNow() + 10 * 60_000
  Date.now = () => t
  state.fail = { "/store/products": 503 }
  const r = await get(w, "/products/tea")
  assert.equal(r.res.status, 200)
  assert.match(r.body, /Tea pk_a/)
  assert.ok(["stale-if-error", "miss"].includes(r.html), r.html) // from the HTML copy, or rendered from stale data
  assert.ok(ok.body.length > 0)
})

test("an allow-listed page that sets a cookie is never stored (end to end through the middleware)", async () => {
  const app = (await fresh(cookieAppFile)).default
  const env = { MEDUSA_URL: "http://backend.test", PUBLISHABLE_KEY: "pk_a", HTML_CACHE: "1" }
  const call = (path) => app.fetch(new Request(`https://store.test${path}`), env, ctxStub())
  const a = await call("/")
  assert.match(a.headers.get("set-cookie") ?? "", /fos_recent=/)
  await call("/")
  assert.equal(cache.htmlPuts().length, 0, "a response with Set-Cookie is not stored")
  await call("/products")
  assert.equal(cache.htmlPuts().length, 1, "the same middleware stores a cookie-free page")
})

test("scheme and port each get their own page; only the canonical query spelling is cached (canonical links use all three)", async () => {
  core()
  const w = (await fresh(workerFile)).default
  const at = async (url) => {
    const ctx = ctxStub()
    const res = await w.fetch(new Request(url), ON, ctx)
    const body = await res.text()
    await Promise.allSettled(ctx.waits)
    return { html: /html;desc="([a-z-]+)"/.exec(res.headers.get("server-timing") ?? "")?.[1], canonical: /<link rel="canonical" href="([^"]+)"/.exec(body)?.[1] }
  }
  const b = await at("https://store.test/products?category=pcat_1&sort=newest")
  assert.equal(b.html, "miss")
  assert.equal((await at("https://store.test/products?category=pcat_1&sort=newest")).html, "hit")
  // Another spelling of the same page is served, uncached, with its own canonical; it never reaches the cache.
  const a = await at("https://store.test/products?sort=newest&category=pcat_1")
  assert.equal(a.html, "bypass")
  assert.notEqual(a.canonical, b.canonical)
  const http = await at("http://store.test/products?category=pcat_1&sort=newest")
  assert.equal(http.html, "miss")
  assert.match(http.canonical, /^http:/)
  const port = await at("https://store.test:8443/products?category=pcat_1&sort=newest")
  assert.equal(port.html, "miss")
  assert.match(port.canonical, /:8443\//)
})
