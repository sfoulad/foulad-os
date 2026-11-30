/**
 * Edge layer (AR-03 phase A, AR-12, AR-13) and the edge health probe (B2). Offline: the Worker is bundled with esbuild,
 * Core is a stubbed fetch, and the Workers Cache API is a fake `caches.default`.
 *   node --test test/unit/edge.test.mjs
 */
import test, { before, after, beforeEach } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL, fileURLToPath } from "node:url"
import { build } from "esbuild"

const ENV = { MEDUSA_URL: "http://backend.test", PUBLISHABLE_KEY: "pk_a" }
let dir, gen = 0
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
let workerFile, edgeFile, probeFile, medusaFile
// Fresh module state (isolate caches) for each import.
const fresh = async (file) => import(pathToFileURL(file).href + "?g=" + gen++)

class FakeCache {
  constructor() { this.store = new Map(); this.puts = [] }
  async match(key) {
    const e = this.store.get(String(key))
    return e ? new Response(e.body, { headers: e.headers }) : undefined
  }
  async put(key, res) {
    const body = await res.text()
    this.puts.push({ key: String(key), body, headers: Object.fromEntries(res.headers) })
    this.store.set(String(key), { body, headers: Object.fromEntries(res.headers) })
  }
  async delete(key) { return this.store.delete(String(key)) }
}

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "storefront-edge-test-"))
  workerFile = await bundle("index.tsx", "worker")
  edgeFile = await bundle("edge.ts", "edge")
  probeFile = await bundle("edge-probe.ts", "probe")
  medusaFile = await bundle("medusa.ts", "medusa")
  globalThis.HTMLRewriter = class { on() { return this } transform(r) { return r } }
})

after(() => {
  globalThis.fetch = realFetch
  Date.now = realNow
  delete globalThis.caches
  if (dir) rmSync(dir, { recursive: true, force: true })
})

let cache, log
beforeEach(() => {
  cache = new FakeCache()
  globalThis.caches = { default: cache }
  Date.now = realNow
  log = []
})

const json = (b, init = {}) => new Response(JSON.stringify(b), { status: init.status ?? 200, headers: { "content-type": "application/json", ...(init.headers ?? {}) } })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Core stub: per-tenant data keyed by publishable key, with a delay so overlap (parallelism) is observable. */
function core({ delay = 20, fail = {}, headers = {} } = {}) {
  globalThis.fetch = async (input, init = {}) => {
    const u = new URL(typeof input === "string" ? input : input.url)
    const h = init.headers ?? {}
    const pk = h["x-publishable-api-key"] ?? ""
    const entry = { path: u.pathname, query: u.search, pk, auth: !!h.authorization, method: init.method ?? "GET", signal: !!init.signal, start: realNow() }
    log.push(entry)
    await sleep(delay)
    entry.end = realNow()
    const f = fail[u.pathname]
    if (f === "throw") throw Object.assign(new Error("timed out"), { name: "TimeoutError" })
    if (f) return json({ message: "boom" }, { status: f })
    const hd = headers[u.pathname] ?? {}
    if (u.pathname === "/store/sedra/tenant") return json({ tenant: { name: `Shop ${pk}`, default_locale: "en", region_id: `reg_${pk}`, currency_code: "bhd" } }, { headers: hd })
    if (u.pathname === "/store/sedra/site") return json({ site: null }, { headers: hd })
    if (u.pathname === "/store/sedra/categories") return json({ product_categories: [{ id: `cat_${pk}`, name: `Cat ${pk}` }] }, { headers: hd })
    if (u.pathname === "/store/sedra/delivery-options") return json({ options: [{ id: "so_1", name: `Courier ${pk}`, amount: 1, currency_code: "bhd", kind: "delivery" }] }, { headers: hd })
    if (u.pathname === "/store/products") {
      const handle = u.searchParams.get("handle")
      const p = { id: "prod_1", title: `Tea ${pk}`, handle: handle ?? "tea", variants: [{ id: "var_1", calculated_price: { calculated_amount: 2, currency_code: "bhd" }, manage_inventory: false }] }
      return json({ products: [p], count: 1 }, { headers: hd })
    }
    if (u.pathname.startsWith("/store/carts/")) return json({ cart: { id: "cart_1", items: [{ id: "li_1", quantity: 2, unit_price: 2, title: `Secret ${pk}` }], currency_code: "bhd", metadata: {} } }, { headers: { "set-cookie": "x=1", ...hd } })
    if (u.pathname === "/sedra/sites/resolve") return json(u.searchParams.get("address") === "shop" ? { publishable_key: "pk_shop", address: "shop", redirect_to: null } : null, { status: u.searchParams.get("address") === "shop" ? 200 : 404 })
    if (u.pathname.startsWith("/sedra/customer")) return json({ first_name: "Private" })
    return json({})
  }
}

const ctxStub = () => {
  const waits = []
  return { waits, waitUntil: (p) => waits.push(p), passThroughOnException() {} }
}
async function get(w, path, { env = ENV, cookie, host = "store.test" } = {}) {
  const ctx = ctxStub()
  const res = await w.fetch(new Request(`https://${host}${path}`, { headers: cookie ? { cookie } : {} }), env, ctx)
  const body = await res.text()
  await Promise.allSettled(ctx.waits)
  return { res, body }
}

// ---------- cache keys ----------

test("cache keys: tenant, host, base path, locale, currency and query all separate entries", async () => {
  const e = await fresh(edgeFile)
  const base = { api: "http://backend.test", path: "/store/products?region_id=reg_1&limit=8", pk: "pk_a", host: "a.test", base: "", locale: "en", currency: "default" }
  const k = e.canonicalKey(base)
  const variants = [
    { pk: "pk_b" }, { host: "b.test" }, { base: "/shop" }, { locale: "ar" }, { currency: "sar" },
    { path: "/store/products?region_id=reg_2&limit=8" }, { path: "/store/products?region_id=reg_1&limit=8&handle=tea" },
    { api: "http://other.test" },
  ]
  for (const v of variants) assert.notEqual(e.canonicalKey({ ...base, ...v }), k, JSON.stringify(v))
  assert.equal(e.canonicalKey({ ...base, path: "/store/products?limit=8&region_id=reg_1" }), k, "query order does not matter")
  assert.equal(e.canonicalKey({ ...base, host: "A.TEST" }), k, "host is case-insensitive")
  const u1 = await e.cacheKeyUrl(base), u2 = await e.cacheKeyUrl({ ...base, pk: "pk_b" })
  assert.match(u1, /^https:\/\/a\.test\/__sedra-edge\/v1\/[0-9a-f]{64}$/)
  assert.notEqual(u1, u2)
  assert.doesNotMatch(u1, /pk_a/, "the key URL does not carry the raw query or key")
})

test("only allow-listed public GET reads are cacheable", async () => {
  const e = await fresh(edgeFile)
  for (const p of ["/store/sedra/tenant", "/store/sedra/site", "/store/sedra/categories", "/store/products?handle=x", "/store/sedra/delivery-options", "/sedra/sites/resolve?address=x"]) assert.ok(e.edgeRule("GET", p, false), p)
  assert.equal(e.edgeRule("POST", "/store/products", false), null)
  assert.equal(e.edgeRule("GET", "/store/products", true), null, "a customer token makes it personal")
  assert.equal(e.edgeRule("GET", "/store/sedra/site?preview=tok_1234567890", false), null)
  assert.equal(e.edgeRule("GET", "/sedra/sites/resolve?address=x&preview=tok_1234567890", false), null)
  for (const p of ["/store/carts/cart_1", "/store/orders/o_1", "/sedra/customer/account/profile", "/store/sedra/payment-providers", "/store/shipping-options?cart_id=c", "/auth/customer/emailpass"]) assert.equal(e.edgeRule("GET", p, false), null, p)
})

test("Core's cache directives are respected", async () => {
  const e = await fresh(edgeFile)
  const H = (o) => new Headers(o)
  assert.deepEqual(e.storePolicy(200, H({}), 30), { fresh: 30, shared: true })
  assert.deepEqual(e.storePolicy(200, H({ "cache-control": "public, max-age=10" }), 30), { fresh: 10, shared: true }, "shorter TTL wins")
  assert.deepEqual(e.storePolicy(200, H({ "cache-control": "public, max-age=600" }), 30), { fresh: 30, shared: true }, "never longer than ours")
  assert.deepEqual(e.storePolicy(200, H({ "cache-control": "private, max-age=60" }), 60), { fresh: 60, shared: false }, "private: isolate copy only")
  assert.deepEqual(e.storePolicy(200, H({ "cache-control": "private, max-age=60", "sedra-edge-cache-control": "max-age=60" }), 60), { fresh: 60, shared: true }, "targeted field opts in")
  assert.equal(e.storePolicy(200, H({ "cache-control": "public", "sedra-edge-cache-control": "no-store" }), 60), null, "targeted field opts out")
  assert.equal(e.storePolicy(200, H({ "cache-control": "no-store" }), 60), null)
  assert.equal(e.storePolicy(200, H({ "cache-control": "no-cache" }), 60), null)
  assert.equal(e.storePolicy(200, H({ "cache-control": "max-age=0" }), 60), null)
  assert.equal(e.storePolicy(200, H({ "set-cookie": "a=b" }), 60), null, "Set-Cookie is never stored")
  assert.equal(e.storePolicy(404, H({}), 60), null)
  assert.equal(e.storePolicy(500, H({}), 60), null)
})

// ---------- worker behaviour ----------

test("product page: independent Core calls run in parallel (2 rounds; the cart joins round 1)", async () => {
  // Deterministic: Core answers the tenant only once site, delivery options and the cart have all been requested.
  // A Worker that waited for the tenant before starting them would make this time out (and fail).
  core({ delay: 5 })
  const inner = globalThis.fetch
  let sawOthers = false
  const started = (p) => log.some((x) => x.path.startsWith(p))
  globalThis.fetch = async (input, init) => {
    const u = new URL(typeof input === "string" ? input : input.url)
    if (u.pathname === "/store/sedra/tenant") {
      const until = realNow() + 2000
      while (!(started("/store/sedra/site") && started("/store/sedra/delivery-options") && started("/store/carts/")) && realNow() < until) await sleep(5)
      sawOthers = started("/store/sedra/site") && started("/store/sedra/delivery-options") && started("/store/carts/")
    }
    return inner(input, init)
  }
  const w = (await fresh(workerFile)).default
  const { res } = await get(w, "/products/tea", { cookie: "fos_cart=cart_1" })
  assert.equal(res.status, 200)
  assert.ok(sawOthers, "site, delivery options and the cart were requested before the tenant answered")
  const tenantEnd = log.find((x) => x.path === "/store/sedra/tenant").end
  assert.ok(log.find((x) => x.path === "/store/products").start >= tenantEnd - 1, "the product read waits only for the tenant (region)")
})

test("cart page fetches the cart once, in parallel with the tenant", async () => {
  core({ delay: 30 })
  const w = (await fresh(workerFile)).default
  const { res, body } = await get(w, "/cart", { cookie: "fos_cart=cart_1" })
  assert.equal(res.status, 200)
  assert.equal(log.filter((x) => x.path.startsWith("/store/carts/")).length, 1)
  assert.match(body, /Secret pk_a/)
})

test("Server-Timing has one entry per Core call, the cache result and the total", async () => {
  core()
  const w = (await fresh(workerFile)).default
  let { res } = await get(w, "/products/tea")
  const st = res.headers.get("server-timing")
  assert.match(st, /core-tenant;dur=\d+;desc="miss"/)
  assert.match(st, /core-products;dur=\d+;desc="miss"/)
  assert.match(st, /core-delivery;dur=\d+;desc="miss"/)
  assert.match(st, /cache;desc="miss"/)
  assert.match(st, /total;dur=\d+/)
  ;({ res } = await get(w, "/products/tea"))
  assert.match(res.headers.get("server-timing"), /core-products;dur=\d+;desc="hit"/)
  assert.match(res.headers.get("server-timing"), /cache;desc="hit"/)
  assert.match(res.headers.get("cache-control"), /private, no-store/, "HTML itself is still never cached (phase B not implemented)")
})

test("second view is served from the edge cache in a new isolate; tenants never share entries", async () => {
  core()
  const w1 = (await fresh(workerFile)).default
  await get(w1, "/products/tea")
  const calls = log.length
  const w2 = (await fresh(workerFile)).default // new isolate: empty isolate cache, same data centre cache
  const { body } = await get(w2, "/products/tea")
  assert.match(body, /Tea pk_a/)
  assert.equal(log.filter((x) => x.path === "/store/products").length, 1, "products came from the edge cache")
  assert.ok(log.length - calls <= 2, "only private-marked reads (tenant, site) go back to Core without Core's opt-in")
  // Another business (publishable key) on the same host: nothing leaks across.
  const { body: b2 } = await get(w2, "/products/tea", { env: { ...ENV, PUBLISHABLE_KEY: "pk_b" } })
  assert.match(b2, /Tea pk_b/)
  assert.doesNotMatch(b2, /pk_a/)
  // Another locale: separate entry.
  const before = log.filter((x) => x.path === "/store/products").length
  await get(w2, "/products/tea?lang=ar")
  assert.equal(log.filter((x) => x.path === "/store/products").length, before + 1)
})

test("Core's private tenant/site/categories stay out of the shared cache unless Core opts in", async () => {
  core({ headers: { "/store/sedra/tenant": { "cache-control": "private, max-age=60" }, "/store/sedra/site": { "cache-control": "private, max-age=60", "sedra-edge-cache-control": "max-age=60" } } })
  const w = (await fresh(workerFile)).default
  await get(w, "/products/tea")
  const stored = cache.puts.map((p) => p.body)
  assert.ok(!stored.some((b) => b.includes('"tenant"')), "private tenant not in the shared cache")
  assert.ok(stored.some((b) => b.includes('"site"')), "site opted in with Sedra-Edge-Cache-Control")
})

test("personalised responses are never cached: carts, customer calls, signed-in reads, Set-Cookie", async () => {
  core()
  const w = (await fresh(workerFile)).default
  await get(w, "/cart", { cookie: "fos_cart=cart_1; fos_ct=tok_customer" })
  await get(w, "/products/tea", { cookie: "fos_cart=cart_1; fos_ct=tok_customer" })
  await get(w, "/checkout", { cookie: "fos_cart=cart_1; fos_ct=tok_customer" })
  for (const p of cache.puts) {
    assert.doesNotMatch(p.body, /Secret|Private|cart_1/, "no cart or customer data in the cache")
    assert.match(p.headers["cache-control"], /^public, max-age=\d+$/)
  }
  // The same cart read twice in separate requests goes to Core twice.
  const n = log.filter((x) => x.path.startsWith("/store/carts/")).length
  await get(w, "/cart", { cookie: "fos_cart=cart_1" })
  assert.equal(log.filter((x) => x.path.startsWith("/store/carts/")).length, n + 1)
})

test("stale-if-error: allow-listed public reads fall back to the last copy; product reads (stock) never do; otherwise a 503 page", async () => {
  core()
  let w = (await fresh(workerFile)).default
  await get(w, "/products/tea")
  // Ten minutes later Core fails for the tenant (5xx) and the product read (5xx): past fresh and revalidation windows.
  const t = realNow() + 10 * 60 * 1000
  Date.now = () => t
  core({ fail: { "/store/sedra/tenant": 503 } })
  w = (await fresh(workerFile)).default
  let r = await get(w, "/products/tea")
  assert.equal(r.res.status, 200)
  assert.match(r.res.headers.get("server-timing"), /core-tenant;dur=\d+;desc="stale-if-error"/)
  // Products carry prices and stock: a 5xx is never replaced by a stale copy (ten more minutes later).
  Date.now = () => t + 10 * 60 * 1000
  core({ fail: { "/store/products": 503 } })
  w = (await fresh(workerFile)).default
  r = await get(w, "/products/tea")
  assert.notEqual(r.res.status, 200)
  assert.doesNotMatch(r.body, /Tea pk_a/)
  assert.doesNotMatch(r.res.headers.get("server-timing") ?? "", /core-products;[^,]*stale-if-error/)
  // Nothing cached and Core failing: no stale copy to serve, and no backend text reaches the shopper.
  Date.now = realNow
  cache = new FakeCache(); globalThis.caches = { default: cache }
  core({ fail: { "/store/sedra/tenant": "throw" } })
  w = (await fresh(workerFile)).default
  r = await get(w, "/products/tea")
  assert.ok(r.res.status >= 500)
  assert.doesNotMatch(r.body, /timed out|boom|Tea pk_a/)
})

// ---------- stale-if-error policy (owner decision 2026-11-30: one hour at most, public reads only) ----------

test("stale-if-error windows: explicit allow-list, capped at one hour; stock, checkout and personal reads never", async () => {
  const e = await fresh(edgeFile)
  assert.equal(e.STALE_IF_ERROR_MAX_S, 3600)
  const rule = (p) => e.edgeRule("GET", p, false)
  const w = (p) => e.staleIfErrorWindow(rule(p), p)
  assert.equal(w("/store/sedra/tenant"), 3600)
  assert.equal(w("/store/sedra/site"), 3600)
  assert.equal(w("/store/sedra/categories"), 3600)
  assert.equal(w("/sedra/sites/resolve?address=x"), 15 * 60)
  assert.equal(w("/store/products?region_id=r&fields=id,variants.inventory_quantity"), 0, "product reads carry stock")
  assert.equal(w("/store/products?handle=tea"), 0, "product reads are not on the allow-list")
  assert.equal(w("/store/sedra/delivery-options"), 0, "checkout data")
  for (const r of e.EDGE_RULES) assert.ok((r.staleIfError ?? 0) <= 3600, r.name)
  // Whatever a rule says, the window is capped at one hour and denied paths and stock fields get none.
  const long = { name: "x", test: /./, fresh: 30, swr: 30, staleIfError: 6 * 3600 }
  assert.equal(e.staleIfErrorWindow(long, "/store/sedra/anything"), 3600)
  for (const p of ["/store/carts/c1", "/store/sedra/carts/c1/checkout-policy", "/store/payment-collections", "/store/sedra/payment-providers", "/store/customers/me", "/sedra/customer/account/profile", "/store/orders/o1", "/store/sedra/orders/o1", "/auth/customer/emailpass", "/store/shipping-options", "/store/sedra/inventory/levels", "/store/sedra/stock", "/store/sedra/availability", "/store/sedra/thing?fields=*variants.inventory_quantity", "/store/sedra/thing?fields=stocked_quantity"]) {
    assert.equal(e.staleIfErrorWindow(long, p), 0, p)
  }
  assert.equal(e.staleIfErrorWindow(null, "/store/sedra/tenant"), 0)
  assert.equal(e.staleIfErrorWindow({ ...long, staleIfError: undefined }, "/store/sedra/tenant"), 0, "absent means never")
})

test("stale-if-error request rules: any cookie, authorization, non-GET, or a cart/checkout/payment/account/customer/order path is excluded", async () => {
  const e = await fresh(edgeFile)
  const ok = (m, p, q = "", cookie = null, auth = null) => e.staleIfErrorRequest(m, p, q, cookie, auth).ok
  assert.ok(ok("GET", "/"))
  assert.ok(ok("GET", "/products/tea"))
  assert.ok(ok("GET", "/shop/pages/about"))
  assert.ok(ok("GET", "/search", "", "__cf_bm=x; _cfuvid=y; cf_clearance=z"), "Cloudflare's own bot cookies carry no Sedra state")
  for (const cookie of ["fos_lang=ar", "fos_cart=cart_1", "fos_customer=t", "sedra_session=x", "anything=1", "fos_recent=tea"]) assert.equal(ok("GET", "/", "", cookie), false, cookie)
  assert.equal(ok("GET", "/", "", null, "Bearer x"), false)
  assert.equal(ok("POST", "/products"), false)
  for (const p of ["/cart", "/checkout", "/checkout/return", "/account/login", "/order/o_1", "/shop/cart", "/shop/checkout/return", "/lang/ar", "/payment/return", "/customer"]) assert.equal(ok("GET", p), false, p)
  assert.equal(ok("GET", "/", "?cart_id=c1"), false)
  assert.equal(ok("GET", "/pages/x", "?preview=tok"), false)
})

test("stale-if-error ends one hour after a copy's revalidation window", async () => {
  core()
  let w = (await fresh(workerFile)).default
  await get(w, "/search")
  let t = realNow() + (30 + 30 + 3600 - 60) * 1000 // tenant: 30 s fresh + 30 s revalidation + 1 h, minus a minute
  Date.now = () => t
  core({ fail: { "/store/sedra/tenant": 503 } })
  w = (await fresh(workerFile)).default
  let r = await get(w, "/search")
  assert.equal(r.res.status, 200, "inside the hour")
  assert.match(r.res.headers.get("server-timing"), /core-tenant;dur=\d+;desc="stale-if-error"/)
  t = realNow() + (30 + 30 + 3600 + 60) * 1000
  w = (await fresh(workerFile)).default
  r = await get(w, "/search")
  assert.notEqual(r.res.status, 200, "past the hour: no stale copy")
  assert.doesNotMatch(r.res.headers.get("server-timing") ?? "", /stale-if-error/)
})

test("stale-if-error is never used for a request with a cookie, authorization, or on a cart or checkout path", async () => {
  core()
  let w = (await fresh(workerFile)).default
  await get(w, "/search")
  const t = realNow() + 10 * 60_000
  Date.now = () => t
  core({ fail: { "/store/sedra/tenant": 503 } })
  for (const opts of [{ cookie: "fos_lang=en" }, { cookie: "fos_cart=cart_1" }]) {
    w = (await fresh(workerFile)).default
    const r = await get(w, "/search", opts)
    assert.notEqual(r.res.status, 200, JSON.stringify(opts))
    assert.doesNotMatch(r.res.headers.get("server-timing") ?? "", /stale-if-error/, JSON.stringify(opts))
  }
  w = (await fresh(workerFile)).default
  const ctx = ctxStub()
  const res = await w.fetch(new Request("https://store.test/search", { headers: { authorization: "Bearer x" } }), ENV, ctx)
  await res.text(); await Promise.allSettled(ctx.waits)
  assert.notEqual(res.status, 200, "authorization")
  for (const path of ["/cart", "/checkout"]) {
    w = (await fresh(workerFile)).default
    const r = await get(w, path)
    assert.doesNotMatch(r.res.headers.get("server-timing") ?? "", /stale-if-error/, path)
  }
  // The same anonymous request with no cookie is still served from the copy.
  w = (await fresh(workerFile)).default
  assert.equal((await get(w, "/search")).res.status, 200)
})

test("a copy of a response marked private never backs a stale-if-error answer", async () => {
  core({ headers: { "/store/sedra/tenant": { "cache-control": "private, max-age=30" } } })
  const w = (await fresh(workerFile)).default
  await get(w, "/search")
  const t = realNow() + 10 * 60_000
  Date.now = () => t
  withCore((u) => (u.pathname === "/store/sedra/tenant" ? json({ message: "down" }, { status: 503 }) : null))
  const r = await get(w, "/search") // same isolate: the private copy is in the isolate cache
  assert.notEqual(r.res.status, 200)
  assert.doesNotMatch(r.res.headers.get("server-timing") ?? "", /stale-if-error/)
})

test("responses with Set-Cookie or no-store are never stored, so never served stale", async () => {
  for (const hd of [{ "set-cookie": "a=b" }, { "cache-control": "no-store" }]) {
    cache = new FakeCache(); globalThis.caches = { default: cache }
    Date.now = realNow
    core({ headers: { "/store/sedra/tenant": hd } })
    const w = (await fresh(workerFile)).default
    await get(w, "/search")
    const t = realNow() + 10 * 60_000
    Date.now = () => t
    withCore((u) => (u.pathname === "/store/sedra/tenant" ? json({ message: "down" }, { status: 503 }) : null))
    const r = await get(w, "/search")
    assert.notEqual(r.res.status, 200, JSON.stringify(hd))
  }
})

test("a failing cart is never replaced by a stale copy", async () => {
  core()
  let w = (await fresh(workerFile)).default
  await get(w, "/cart", { cookie: "fos_cart=cart_1" })
  core({ fail: { "/store/carts/cart_1": 500 } })
  const { body } = await get(w, "/cart", { cookie: "fos_cart=cart_1" })
  assert.doesNotMatch(body, /Secret/)
})

test("address stores: resolution is cached, base path is in the key", async () => {
  core()
  const env = { ...ENV, PUBLISHABLE_KEY: "", ROOT_HOST: "sedra.one" }
  let w = (await fresh(workerFile)).default
  const r = await get(w, "/shop/products/tea", { env, host: "sedra.one" })
  assert.equal(r.res.status, 200)
  w = (await fresh(workerFile)).default
  const before = log.filter((x) => x.path === "/sedra/sites/resolve").length
  await get(w, "/shop/products/tea", { env, host: "sedra.one" })
  assert.equal(log.filter((x) => x.path === "/sedra/sites/resolve").length, before, "resolve served from the edge cache")
  assert.ok(cache.puts.every((p) => p.key.startsWith("https://sedra.one/__sedra-edge/v1/")))
})

test("EDGE_CACHE=0 turns the Cache API off", async () => {
  core()
  const w = (await fresh(workerFile)).default
  await get(w, "/products/tea", { env: { ...ENV, EDGE_CACHE: "0" } })
  assert.equal(cache.puts.length, 0)
})

// ---------- edge health probe ----------

class FakeKV {
  constructor() { this.m = new Map(); this.writes = 0 }
  async get(k, t) { const v = this.m.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v }
  async put(k, v) { this.writes++; this.m.set(k, v) }
}

test("edge probe is inert without the flag or the KV binding", async () => {
  const p = await fresh(probeFile)
  let called = 0
  globalThis.fetch = async () => { called++; return new Response("ok") }
  assert.equal(await p.runEdgeProbe({ ...ENV }), null)
  assert.equal(await p.runEdgeProbe({ ...ENV, EDGE_PROBE: "1" }), null)
  assert.equal(await p.runEdgeProbe({ ...ENV, EDGE_HEALTH: new FakeKV() }), null)
  assert.equal(called, 0)
})

test("edge probe measures each target with Core's thresholds and keeps a bounded history", async () => {
  const p = await fresh(probeFile)
  globalThis.fetch = async (url, init) => {
    assert.equal(init.redirect, "manual")
    assert.ok(init.signal)
    if (url.includes("down")) return new Response("x", { status: 502, headers: { "cf-ray": "abc-BAH" } })
    if (url.includes("slow")) { await sleep(2600); return new Response("x", { status: 200 }) }
    if (url.includes("dead")) throw Object.assign(new Error("t"), { name: "TimeoutError" })
    return new Response("x", { status: 200, headers: { "cf-ray": "8f00-DXB" } })
  }
  const kv = new FakeKV()
  const env = { ...ENV, EDGE_PROBE: "1", EDGE_HEALTH: kv, EDGE_PROBE_URLS: "ok=https://ok.test/,down=https://down.test/,slow=https://slow.test/,dead=https://dead.test/,bad=http://insecure.test/" }
  const r = await p.runEdgeProbe(env, "*/2 * * * *")
  const by = Object.fromEntries(r.probes.map((x) => [x.name, x]))
  assert.deepEqual(Object.keys(by), ["ok", "down", "slow", "dead"], "only https targets")
  assert.equal(by.ok.status, "ok"); assert.equal(by.ok.colo, "DXB")
  assert.equal(by.down.status, "down"); assert.equal(by.down.http, 502)
  assert.equal(by.slow.status, "degraded")
  assert.equal(by.dead.status, "down"); assert.equal(by.dead.detail, "timeout")
  assert.equal(r.overall, "down")
  assert.equal(kv.writes, 1, "one KV write per run")
  for (let i = 0; i < 70; i++) await p.runEdgeProbe({ ...env, EDGE_PROBE_URLS: "ok=https://ok.test/" })
  const stored = await kv.get("edge-health:v1", "json")
  assert.equal(stored.history.length, p.HISTORY_MAX)
  assert.equal(stored.latest.overall, "ok")
})

test("edge health read endpoint needs the token and the binding", async () => {
  const kv = new FakeKV()
  await kv.put("edge-health:v1", JSON.stringify({ latest: { overall: "ok" }, history: [] }))
  const w = (await fresh(workerFile)).default
  const call = (env, auth) => w.fetch(new Request("https://sites.sedra.one/_sedra/edge-health", { headers: auth ? { authorization: auth } : {} }), env, ctxStub())
  assert.equal((await call({ ...ENV, EDGE_HEALTH: kv })).status, 404, "no token configured")
  assert.equal((await call({ ...ENV, EDGE_HEALTH_TOKEN: "s3cret-token" })).status, 404, "no binding")
  assert.equal((await call({ ...ENV, EDGE_HEALTH: kv, EDGE_HEALTH_TOKEN: "s3cret-token" })).status, 401)
  assert.equal((await call({ ...ENV, EDGE_HEALTH: kv, EDGE_HEALTH_TOKEN: "s3cret-token" }, "Bearer wrong-token!")).status, 401)
  const ok = await call({ ...ENV, EDGE_HEALTH: kv, EDGE_HEALTH_TOKEN: "s3cret-token" }, "Bearer s3cret-token")
  assert.equal(ok.status, 200)
  assert.equal((await ok.json()).latest.overall, "ok")
})

// ---------- review follow-ups ----------

test("stale-while-revalidate: after the fresh window the copy is served once and refreshed in the background", async () => {
  core()
  const w = (await fresh(workerFile)).default
  await get(w, "/products/tea")
  const n = log.filter((x) => x.path === "/store/products").length
  const t = realNow() + 40_000 // products: 30 s fresh, then 30 s stale-while-revalidate
  Date.now = () => t
  const { res } = await get(w, "/products/tea")
  assert.match(res.headers.get("server-timing"), /core-products;dur=\d+;desc="stale"/)
  assert.match(res.headers.get("server-timing"), /cache;desc="(stale|miss)"/, "the summary never calls a stale answer a hit")
  assert.equal(log.filter((x) => x.path === "/store/products").length, n + 1, "refreshed in the background")
  const again = await get(w, "/products/tea")
  assert.match(again.res.headers.get("server-timing"), /core-products;dur=\d+;desc="hit"/)
})

test("query order is normalised: the same read with parameters in another order is a hit", async () => {
  core()
  const e = await fresh(edgeFile)
  e.resetEdgeState()
  const send = (url, init) => fetch(url, init)
  const call = (path) => e.coreCall({ url: "http://backend.test" + path, path, init: { method: "GET", headers: {} }, method: "GET", hasAuth: false, send, key: { api: "http://backend.test", pk: "pk_a", host: "a.test", base: "", locale: "default", currency: "default" }, edge: true })
  assert.equal((await call("/store/products?region_id=r1&limit=8&order=-created_at")).cache, "miss")
  assert.equal((await call("/store/products?order=-created_at&limit=8&region_id=r1")).cache, "hit")
})

test("a 4xx from Core is never replaced by a stale copy (a removed product is gone)", async () => {
  core()
  const w = (await fresh(workerFile)).default
  await get(w, "/products/tea")
  const t = realNow() + 10 * 60_000 // past fresh and stale-while-revalidate, inside stale-if-error
  Date.now = () => t
  globalThis.fetch = ((orig) => async (input, init) => {
    const u = new URL(typeof input === "string" ? input : input.url)
    return u.pathname === "/store/products" ? json({ message: "not found" }, { status: 404 }) : orig(input, init)
  })(globalThis.fetch)
  const { res, body } = await get(w, "/products/tea")
  assert.doesNotMatch(body, /Tea pk_a/)
  assert.notEqual(res.status, 200)
})

test("checkout accepts only delivery options that are enabled now (live read, not the cached list)", async () => {
  core()
  const w = (await fresh(workerFile)).default
  await get(w, "/products/tea") // caches delivery options with so_1
  // The business disables so_1: Core's live list is empty, the edge copy still has it.
  globalThis.fetch = ((orig) => async (input, init) => {
    const u = new URL(typeof input === "string" ? input : input.url)
    return u.pathname === "/store/sedra/delivery-options" ? json({ options: [] }) : orig(input, init)
  })(globalThis.fetch)
  const post = async (path, form) => {
    const ctx = ctxStub()
    const res = await w.fetch(new Request(`https://store.test${path}`, { method: "POST", headers: { cookie: "fos_cart=cart_1", origin: "https://store.test", "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form) }), ENV, ctx)
    await Promise.allSettled(ctx.waits)
    return res
  }
  for (const path of ["/checkout/address", "/checkout/complete"]) {
    const res = await post(path, { option_id: "so_1", area: "1", road: "2", building: "3", city: "Manama", provider: "sandbox:success" })
    assert.equal(res.status, 303, path)
    assert.match(res.headers.get("location") ?? "", /\/checkout\?edit=2&error=/, path)
  }
  assert.ok(!log.some((x) => x.method === "POST" && /shipping-methods|complete/.test(x.path)), "nothing was submitted to Core")
})

test("site resolution is served stale for 15 minutes at most during an outage", async () => {
  core()
  const env = { ...ENV, PUBLISHABLE_KEY: "", ROOT_HOST: "sedra.one" }
  let w = (await fresh(workerFile)).default
  await get(w, "/shop/products/tea", { env, host: "sedra.one" })
  const down = ((orig) => async (input, init) => {
    const u = new URL(typeof input === "string" ? input : input.url)
    return u.pathname === "/sedra/sites/resolve" ? json({ message: "down" }, { status: 503 }) : orig(input, init)
  })(globalThis.fetch)
  globalThis.fetch = down
  let t = realNow() + 10 * 60_000
  Date.now = () => t
  w = (await fresh(workerFile)).default
  assert.equal((await get(w, "/shop/products/tea", { env, host: "sedra.one" })).res.status, 200, "10 minutes: still served")
  t = realNow() + 20 * 60_000
  w = (await fresh(workerFile)).default
  assert.equal((await get(w, "/shop/products/tea", { env, host: "sedra.one" })).res.status, 404, "20 minutes: no longer served")
})

// ---------- delta review follow-ups ----------

const withCore = (override) => {
  const inner = globalThis.fetch
  globalThis.fetch = async (input, init = {}) => {
    const u = new URL(typeof input === "string" ? input : input.url)
    const r = await override(u, init)
    return r ?? inner(input, init)
  }
}
const postForm = async (w, path, form, cookie = "fos_cart=cart_1") => {
  const ctx = ctxStub()
  const res = await w.fetch(new Request(`https://store.test${path}`, { method: "POST", headers: { cookie, origin: "https://store.test", "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form) }), ENV, ctx)
  await Promise.allSettled(ctx.waits)
  return res
}

test("completion checks the cart's own saved delivery option, not only the posted one", async () => {
  core()
  // The cart was set up with so_1, which the business has since disabled; the form posts so_2, which is enabled.
  withCore((u) => {
    if (u.pathname === "/store/sedra/delivery-options") return json({ options: [{ id: "so_2", name: "Pickup", amount: 0, currency_code: "bhd", kind: "delivery" }] })
    if (u.pathname.startsWith("/store/carts/")) return json({ cart: { id: "cart_1", items: [{ id: "li_1", quantity: 1, unit_price: 2 }], currency_code: "bhd", metadata: { sedra_checkout: { option_id: "so_1", mode: "delivery" } }, shipping_methods: [{ shipping_option_id: "so_1" }] } })
  })
  const w = (await fresh(workerFile)).default
  const res = await postForm(w, "/checkout/complete", { option_id: "so_2", provider: "sandbox:success" })
  assert.equal(res.status, 303)
  assert.match(res.headers.get("location") ?? "", /\/checkout\?edit=2&error=/)
  assert.ok(!log.some((x) => x.method === "POST" && /shipping-methods|complete|payment/.test(x.path)), "nothing was submitted to Core")
})

test("cached and live reads of the same path are separate in the per-request memo", async () => {
  core()
  const { Store } = await fresh(medusaFile)
  let options = [{ id: "so_1", kind: "delivery" }]
  let reads = 0
  withCore((u) => (u.pathname === "/store/sedra/delivery-options" ? (reads++, json({ options })) : null))
  const store = new Store({ ...ENV })
  assert.deepEqual((await store.deliveryOptions()).map((o) => o.id), ["so_1"])
  options = [] // disabled since the cached read
  assert.deepEqual(await store.deliveryOptionsLive(), [], "the live read is never answered from the cached read's memo entry")
  assert.equal(reads, 2)
  // A live read in another request also goes to Core, although a cached copy exists from the first read.
  const s2 = new Store({ ...ENV })
  await s2.deliveryOptionsLive()
  assert.equal(reads, 3)
})

test("a step's error is still shown when the sign-in policy hides the checkout steps", async () => {
  core()
  withCore((u) => (u.pathname === "/store/sedra/carts/cart_1/checkout-policy" ? json({ checkout: { sign_in_required: true } })
    : u.pathname === "/store/sedra/payment-providers" ? json({ payment_providers: [], offline_methods: [] }) : null))
  const w = (await fresh(workerFile)).default
  const { res, body } = await get(w, "/checkout?edit=2&error=Something%20went%20wrong.%20Please%20try%20again.", { cookie: "fos_cart=cart_1" })
  assert.equal(res.status, 200)
  assert.doesNotMatch(body, /action="\/checkout\/details"/, "steps hidden")
  assert.match(body, /class="alert">Something went wrong\. Please try again\./)
})

test("a 4xx on revalidation evicts the stored copy (a removed business is not served stale later)", async () => {
  core()
  let w = (await fresh(workerFile)).default
  await get(w, "/products/tea")
  const keys = cache.store.size
  assert.ok(keys > 0)
  let t = realNow() + 90_000 // tenant (60 s fresh): inside stale-while-revalidate; the background refresh gets a 404
  Date.now = () => t
  withCore((u) => (u.pathname === "/store/sedra/tenant" ? json({ message: "No business" }, { status: 404 }) : null))
  await get(w, "/products/tea")
  // Core is now failing entirely: with the copy evicted there is nothing stale to serve for the tenant.
  t = realNow() + 10 * 60_000
  withCore((u) => (u.pathname === "/store/sedra/tenant" ? json({ message: "down" }, { status: 503 }) : null))
  w = (await fresh(workerFile)).default
  const r = await get(w, "/products/tea")
  assert.notEqual(r.res.status, 200, "the removed business's tenant was not served from a stale copy")
})

// ---------- phase B follow-up: Core's per-IP limit on the tenant read ----------

test("a 429 from Core never evicts a cached copy and falls back to it like a 5xx", async () => {
  core()
  let w = (await fresh(workerFile)).default
  await get(w, "/products/tea")
  const t = realNow() + 10 * 60_000 // past fresh and stale-while-revalidate
  Date.now = () => t
  withCore((u) => (u.pathname === "/store/sedra/tenant" ? json({ message: "Too many requests" }, { status: 429 }) : null))
  const r = await get(w, "/products/tea")
  assert.equal(r.res.status, 200)
  assert.match(r.res.headers.get("server-timing"), /core-tenant;dur=\d+;desc="stale-if-error"/)
  w = (await fresh(workerFile)).default // new isolate: the copy is still in the data-centre cache
  assert.equal((await get(w, "/products/tea")).res.status, 200)
})

test("Core calls, cached reads included, carry the shopper's signed IP when the Worker has the secret", async () => {
  core()
  const seen = []
  withCore((u, init) => { if (u.pathname === "/store/sedra/tenant") seen.push(init.headers ?? {}); return null })
  const w = (await fresh(workerFile)).default
  const secret = "s".repeat(40)
  const ctx = ctxStub()
  await (await w.fetch(new Request("https://store.test/products/tea", { headers: { "cf-connecting-ip": "203.0.113.7" } }), { ...ENV, SEDRA_STOREFRONT_IP_SECRET: secret }, ctx)).text()
  await Promise.allSettled(ctx.waits)
  assert.equal(seen.length, 1)
  const h = seen[0]
  assert.equal(h["x-sedra-client-ip"], "203.0.113.7")
  const { createHmac } = await import("node:crypto")
  assert.equal(h["x-sedra-client-ip-sig"], createHmac("sha256", secret).update(`storefront:203.0.113.7.${h["x-sedra-client-ip-ts"]}`).digest("base64url"))
})
