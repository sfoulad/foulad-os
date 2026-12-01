/** VAT display: offline, pure. A VAT line only when the cart or order carries VAT; VAT wording only for registered businesses. */
import test from "node:test"
import assert from "node:assert/strict"
import { cartTotalsNote, showsVat } from "../src/totals.ts"

test("a VAT line only when tax_total > 0", () => {
  assert.equal(showsVat({ tax_total: 0.55 }), true)
  assert.equal(showsVat({ tax_total: "1.2" }), true)
  for (const o of [{ tax_total: 0 }, { tax_total: "0" }, { tax_total: null }, {}, null, undefined, { tax_total: "x" }, { tax_total: -1 }]) assert.equal(showsVat(o), false, JSON.stringify(o))
})

test("cart note: no VAT wording for a business that is not VAT registered", () => {
  assert.equal(cartTotalsNote("en", false), "Delivery is calculated at checkout.")
  assert.doesNotMatch(cartTotalsNote("en", false), /VAT|tax/i)
  assert.doesNotMatch(cartTotalsNote("ar", false), /ضريبة/)
})

test("cart note: VAT mentioned for a registered business, in English and Arabic", () => {
  assert.match(cartTotalsNote("en", true), /VAT/)
  assert.match(cartTotalsNote("ar", true), /ضريبة القيمة المضافة/)
})
