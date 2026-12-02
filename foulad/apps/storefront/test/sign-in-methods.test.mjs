/** offeredMethods: offline, pure. The storefront shows only what Core offers. */
import test from "node:test"
import assert from "node:assert/strict"
import { offeredMethods } from "../src/sign-in-methods.ts"

const none = { email: false, apple: false, google: false, phone: false }

test("a failed or malformed providers response shows no method (no email fallback)", () => {
  for (const p of [null, undefined, "x", 1, {}, { email: "true" }]) assert.deepEqual(offeredMethods(p), none)
})

test("production today: phone test numbers only is not offered", () => {
  const p = { email: false, apple: false, google: false, phone: false, methods: { phone: { available: true, production: false, status: "test_only", proves: "phone", reason: "test_numbers_only" } } }
  assert.deepEqual(offeredMethods(p), none)
})

test("an older Core without detail: the booleans decide", () => {
  assert.deepEqual(offeredMethods({ email: true, apple: false, google: true, phone: false }), { ...none, email: true, google: true })
})

test("detail saying off wins over a stale boolean (email monthly limit reached)", () => {
  const p = { email: true, google: true, methods: { email: { available: false, production: false, status: "off", reason: "monthly_limit_reached" }, google: { available: true, production: true, status: "production" } } }
  assert.deepEqual(offeredMethods(p), { ...none, google: true })
})

import { customerAuthV2 } from "../src/sign-in-methods.ts"

test("customer authentication v2 is on only when Core announces it with a literal true", () => {
  assert.equal(customerAuthV2({ customer_auth_v2: true }), true)
  for (const p of [null, undefined, "x", 1, {}, { customer_auth_v2: false }, { customer_auth_v2: "true" }, { customer_auth_v2: 1 }]) assert.equal(customerAuthV2(p), false)
})
