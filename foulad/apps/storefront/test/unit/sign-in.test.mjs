/** SFX-07: the sign-in page shows only the methods the providers endpoint reports as available. */
import test from "node:test"
import assert from "node:assert/strict"
import { storefront, tags } from "../helpers/harness.mjs"

test("production today (no email, Apple or Google): password sign-in is the main action, nothing that fails", async () => {
  const sf = await storefront()
  sf.backend.providers = { email: false, apple: false, google: false, phone: false }
  const r = await sf.get("/account/login")
  assert.equal(tags(r.html, /action="\/account\/email"/).length, 0, "no email code form")
  assert.doesNotMatch(r.html, /via\/(apple|google|sedra)/, "no SSO buttons")
  assert.match(r.html, /<a class="btn" href="\/account\/login\?password=1">Sign in with a password<\/a>/)
})

test("when the providers endpoint is unreachable, the same safe set is shown", async () => {
  const sf = await storefront()
  sf.backend.fail["/sedra/customer/auth/providers"] = { status: 503 }
  const r = await sf.get("/account/login")
  assert.equal(tags(r.html, /action="\/account\/email"/).length, 0)
  assert.match(r.html, /href="\/account\/login\?password=1"/)
})

test("each configured method appears, and only then", async () => {
  const sf = await storefront()
  sf.backend.providers = { email: true, apple: true, google: false }
  const r = await sf.get("/account/login", { lang: "ar" })
  assert.equal(tags(r.html, /action="\/account\/email"/).length, 1)
  assert.match(r.html, /href="\/account\/via\/apple"/)
  assert.doesNotMatch(r.html, /via\/google/)
  assert.match(r.html, /href="\/account\/via\/sedra"/)
  assert.match(r.html, /<a class="small muted" href="\/account\/login\?password=1">/, "password is secondary when email works")
})

test("central account with no method available says so instead of a failing form", async () => {
  const sf = await storefront({ env: { MEDUSA_URL: "http://backend.test", PUBLISHABLE_KEY: "", ROOT_HOST: "sedra.one" }, origin: "https://sedra.one" })
  sf.backend.providers = { email: false, apple: false, google: false }
  const r = await sf.get("/account/signin")
  assert.equal(tags(r.html, /action="\/account\/signin\/email"/).length, 0)
  assert.ok(r.text.includes("Sign-in isn’t available right now") || r.text.includes("Sign-in isn't available right now"))
})
