/** checkoutNotice: offline, pure. */
import test from "node:test"
import assert from "node:assert/strict"
import { checkoutNotice } from "../src/checkout-notice.ts"

const base = { sign_in_required: true, sign_in_available: true, reason: "business_policy", businesses: [{ handle: "s", name: "Strict Shop" }], may_checkout: false, refusal_reason: "sign_in_required" }

test("guest checkout (default): no notice, guests allowed", () => {
  for (const p of [null, { ...base, sign_in_required: false, reason: null, businesses: [], may_checkout: true, refusal_reason: null }]) {
    const n = checkoutNotice(p, "en", false)
    assert.equal(n.block, false); assert.equal(n.guestAllowed, true); assert.equal(n.message, null)
  }
})

test("business requires sign-in: forms hidden, sign-in offered, no guest option", () => {
  const n = checkoutNotice(base, "en", false)
  assert.deepEqual([n.block, n.signIn, n.guestAllowed], [true, true, false])
  assert.match(n.message, /requires you to sign in/)
  assert.match(checkoutNotice(base, "ar", false).message, /تسجيل الدخول/)
})

test("marketplace: the strictest seller is named, before any details are collected", () => {
  const p = { ...base, reason: "marketplace_strictest" }
  assert.match(checkoutNotice(p, "en", false).message, /sellers in your cart \(Strict Shop\).*whole cart/)
  assert.match(checkoutNotice(p, "ar", false).message, /Strict Shop/)
  assert.equal(checkoutNotice(p, "en", false).block, true)
})

test("sign-in unavailable: checkout blocked, explained, no sign-in link", () => {
  const p = { ...base, sign_in_available: false, reason: "sign_in_unavailable", refusal_reason: "sign_in_unavailable" }
  for (const loc of ["en", "ar"]) {
    const n = checkoutNotice(p, loc, false)
    assert.deepEqual([n.block, n.signIn, n.guestAllowed], [true, false, false])
  }
  assert.match(checkoutNotice(p, "en", false).message, /requires an account.*isn't available right now.*contact the store/)
  assert.match(checkoutNotice(p, "ar", false).message, /غير متاح حاليًا/)
})

test("signed-in owner: no notice, no guest option", () => {
  const n = checkoutNotice({ ...base, may_checkout: true, refusal_reason: null }, "en", true)
  assert.deepEqual([n.block, n.guestAllowed, n.message], [false, false, null])
})
