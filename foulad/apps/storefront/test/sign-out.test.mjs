/**
 * One sign-out (owner report 2026-12-03, iPhone): signing out on a store also ends the central session, so the next "Account" tap does not
 * sign the shopper straight back in through the hub handoff; signing out on the hub also ends the sedra.one stores' session; and the
 * account menu's Sign out stays visible on a phone (the row wraps instead of scrolling it off screen). Core is stubbed (no network).
 */
import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { build } from "esbuild"
import { storefront } from "./helpers/harness.mjs"

const dir = mkdtempSync(join(tmpdir(), "sf-signout-"))
const out = join(dir, "worker.mjs")
await build({ entryPoints: [new URL("../src/index.tsx", import.meta.url).pathname], bundle: true, format: "esm", platform: "neutral", external: ["node:*"], outfile: out, jsx: "automatic", jsxImportSource: "hono/jsx", mainFields: ["module", "main"], conditions: ["workerd", "worker", "import"], logLevel: "silent" })
writeFileSync(join(dir, "package.json"), JSON.stringify({ type: "module" }))
const worker = (await import(pathToFileURL(out).href)).default

const coreCalls = []
globalThis.fetch = async (url) => {
  coreCalls.push(String(url))
  const u = String(url)
  const body = u.includes("/sites/resolve") ? { publishable_key: "pk_qashop", address: "qashop", redirect_to: null } : u.includes("/auth/providers") ? { phone: true, email: true, apple: true, google: true } : u.includes("/auth/handoff") ? { code: "handoff-code" } : {}
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } })
}
const HUB_ENV = { MEDUSA_URL: "https://api.example.test", PUBLISHABLE_KEY: "", ROOT_HOST: "sedra.one" }
const STORE_ENV = { MEDUSA_URL: "https://api.example.test", PUBLISHABLE_KEY: "pk_test_00000000000000000000" }
const call = (url, env, init) => worker.fetch(new Request(url, init), env, { waitUntil() {} })
const cookies = (r) => (typeof r.headers.getSetCookie === "function" ? r.headers.getSetCookie() : [r.headers.get("set-cookie") ?? ""])
const cleared = (r, name, path) => cookies(r).some((c) => c.startsWith(`${name}=;`) && /Max-Age=0/i.test(c) && c.includes(`Path=${path}`))
const post = (origin, cookie) => ({ method: "POST", headers: { origin, cookie } })

test("store sign-out at sedra.one/<address> ends the store and central sessions and lands on the store's home page (address layer)", async () => {
  // Through the address layer, as in production: it prefixes the Location and the store cookie paths with /<address>.
  const r = await call("https://sedra.one/qashop/account/logout", HUB_ENV, post("https://sedra.one", "fos_ct=store-token; sedra_ct=central-token; fos_cart=cart_1"))
  assert.equal(r.status, 303)
  assert.equal(r.headers.get("location"), "/qashop", "the base once (it was /qashop/qashop/, a 404)")
  assert.ok(cleared(r, "fos_ct", "/qashop"), cookies(r).join("\n"))
  assert.ok(cleared(r, "fos_cart", "/qashop"))
  assert.ok(cleared(r, "sedra_ct", "/account"), "central session cleared on the same host")
  assert.ok(!cookies(r).some((c) => c.startsWith("fos_lo=")), "nothing to ask the hub: its session is already gone")
  const home = await call("https://sedra.one/qashop/", HUB_ENV)
  assert.notEqual(home.status, 404)
})

test("store sign-out on its own domain cannot reach the central cookie, so its next sign-in asks the hub to sign in afresh", async () => {
  const r = await call("https://shop.example.com/account/logout", STORE_ENV, post("https://shop.example.com", "fos_ct=store-token"))
  assert.equal(r.status, 303)
  assert.equal(r.headers.get("location"), "/")
  assert.ok(cleared(r, "fos_ct", "/"))
  assert.ok(!cookies(r).some((c) => c.startsWith("sedra_ct=")), "no cookie for another site")
  assert.ok(cookies(r).some((c) => c.startsWith("fos_lo=1")))
  // The next sign-in on that store (a store harness; Core stubbed) carries prompt=login once.
  const sf = await storefront()
  const via = await sf.get("/account/via/google", { cookie: "fos_lo=1" })
  assert.equal(via.status, 302)
  const to = new URL(via.location)
  assert.equal(to.origin + to.pathname, "https://sedra.one/account/authorize")
  assert.equal(to.searchParams.get("prompt"), "login")
  assert.ok(cleared(via, "fos_lo", "/"), "asked once")
  const again = await sf.get("/account/via/google")
  assert.equal(new URL(again.location).searchParams.get("prompt"), null, "no prompt without a sign-out")
})

test("the hub honours prompt=login: the old central session is dropped and the shopper signs in, not handed straight back", async () => {
  const q = new URLSearchParams({ host: "shop.example.com", challenge: "c".repeat(43), return: "https://shop.example.com/account/sso", via: "google" })
  coreCalls.length = 0
  const fresh = await call(`https://sedra.one/account/authorize?${q}&prompt=login`, HUB_ENV, { headers: { cookie: "sedra_ct=central-token" } })
  assert.equal(fresh.status, 302)
  assert.match(fresh.headers.get("location"), /^\/account\/signin\/via\/google\?next=/)
  assert.ok(!decodeURIComponent(fresh.headers.get("location")).includes("prompt="), "the return trip carries no prompt (no loop)")
  assert.ok(cleared(fresh, "sedra_ct", "/account"))
  assert.ok(!coreCalls.some((u) => u.includes("/auth/handoff")), "no handoff with the old session")
  const sso = await call(`https://sedra.one/account/authorize?${q}`, HUB_ENV, { headers: { cookie: "sedra_ct=central-token" } })
  assert.equal(sso.headers.get("location"), "https://shop.example.com/account/sso?code=handoff-code", "without a sign-out, single sign-on is unchanged")
})

test("hub sign-out ends the central session; store sessions are scoped to their store and end with its own Sign out", async () => {
  const r = await call("https://sedra.one/account/logout", HUB_ENV, post("https://sedra.one", "sedra_ct=central-token"))
  assert.equal(r.status, 303)
  assert.equal(r.headers.get("location"), "/account/signin")
  assert.ok(cleared(r, "sedra_ct", "/account"))
})

test("on a phone the account menu wraps, so Sign out is on screen (it was the ninth item of a scrolling row)", () => {
  const src = readFileSync(new URL("../src/account.tsx", import.meta.url), "utf8")
  const phone = /@media \(max-width:760px\)\{(\.acct\{[^`]*)\}`/.exec(src)?.[1] ?? ""
  assert.match(phone, /\.acct-nav\{flex-direction:row;flex-wrap:wrap\}/)
  assert.doesNotMatch(phone, /overflow-x:auto|nowrap/)
})
