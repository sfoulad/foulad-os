/** D15 sign-in UI (EN and AR): texts, error mapping, resend countdown, no guest/email/password wording. */
import test from "node:test"
import assert from "node:assert/strict"
import { load } from "./helpers/harness.mjs"
const { V2_AR, V2_EN, CLAIM_ERROR_KEYS, PHONE_ERROR_KEYS, ERROR_CODES, CODE_ERROR_TEXT, codeErrorOf, errorKey, resendLeft, v2Error, v2Text } = await load("signin-ui.tsx")

test("English and Arabic have the same keys, no key is empty, and Arabic is Arabic", () => {
  assert.deepEqual(Object.keys(V2_AR).sort(), Object.keys(V2_EN).sort())
  for (const [k, v] of Object.entries(V2_EN)) assert.ok(String(v).length > 3, k)
  for (const [k, v] of Object.entries(V2_AR)) assert.match(v, /[؀-ۿ]/, k)
})
test("no guest, no password or email sign-in wording on the sign-in page (the brand spelling is guarded by tools/guard/brand-name.test.mjs)", () => {
  for (const k of ["title", "subtitle", "phone_title", "number_hint", "send_code", "or_with", "apple", "google", "cart_kept", "code_title", "code_sent"]) {
    assert.doesNotMatch(V2_EN[k], /guest|password|e-?mail/i, k)
    assert.doesNotMatch(V2_AR[k], /(^|[^\u0600-\u06FF])ضيف|كضيف|الضيف|كلمة مرور|البريد/, k) // a standalone "guest" word too (not "hosts", تستضيف)
  }
})
test("every Core reason maps to a translated sentence; unknown reasons get the generic one; Core's text is never used", () => {
  for (const [reason, key] of Object.entries({ ...PHONE_ERROR_KEYS, ...CLAIM_ERROR_KEYS })) {
    assert.ok(V2_EN[key] && V2_AR[key], `${reason} -> ${key}`)
    assert.equal(v2Error("en", reason, reason in CLAIM_ERROR_KEYS ? CLAIM_ERROR_KEYS : undefined), V2_EN[key])
  }
  assert.equal(v2Error("ar", "something_new"), V2_AR.e_generic)
  assert.equal(v2Error("en", null), V2_EN.e_generic)
  assert.equal(errorKey("constructor"), "e_generic") // not an own property of the map
  assert.equal(v2Text("ar"), V2_AR); assert.equal(v2Text("xx"), V2_EN)
})
test("code page errors are a closed set of codes, each with a sentence", () => {
  for (const c of ERROR_CODES) assert.ok(V2_EN[CODE_ERROR_TEXT[c]], c)
  assert.equal(codeErrorOf("invalid_code"), "wrong_code"); assert.equal(codeErrorOf("code_expired"), "expired"); assert.equal(codeErrorOf("too_many_attempts"), "attempts")
  assert.equal(codeErrorOf("rate_limited"), "rate"); assert.equal(codeErrorOf("sms_daily_limit_reached"), "unavailable"); assert.equal(codeErrorOf("nope"), "generic")
})
test("resend countdown counts from the moment the code was sent and never goes below zero", () => {
  assert.equal(resendLeft(1_000_000, 60, 1_000_000), 60)
  assert.equal(resendLeft(1_000_000, 60, 1_000_000 + 15_500), 45)
  assert.equal(resendLeft(1_000_000, 60, 1_000_000 + 61_000), 0)
  assert.equal(resendLeft(1_000_000, 60, 1_000_000 + 999_000), 0)
})
