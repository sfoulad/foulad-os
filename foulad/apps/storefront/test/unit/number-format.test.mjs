/**
 * Number and price formatting. Arabic pages use Arabic-Indic digits with an ASCII "." and "," as separators, never
 * U+066B / U+066C: Tajawal (and other webfonts) have no glyph for them, so 1.800 BHD rendered like 1800.
 */
import test from "node:test"
import assert from "node:assert/strict"
import { load, storefront, product, cartFixture } from "../helpers/harness.mjs"

const { money, num, fmt } = await load("i18n.ts")
const RLM = "‏"
const ARABIC_SEPARATORS = /[٫٬]/

test("English: BHD has three decimals, USD two, grouping with a comma", () => {
  assert.match(money(1.8, "bhd", "en"), /^BHD\s1\.800$/)
  assert.match(money(1234.5, "bhd", "en"), /^BHD\s1,234\.500$/)
  assert.match(money(12, "usd", "en"), /12\.00$/)
  assert.equal(money(null, "bhd", "en"), "")
  assert.equal(num(1234.5, "en"), "1,234.5")
  assert.equal(num(2, "en"), "2")
})

test("Arabic: Arabic-Indic digits, ASCII decimal point and group comma, currency after the amount", () => {
  assert.equal(money(1.8, "bhd", "ar"), `${RLM}١.٨٠٠ د.ب.${RLM}`)
  assert.equal(money(12.5, "bhd", "ar"), `${RLM}١٢.٥٠٠ د.ب.${RLM}`)
  assert.equal(money(1234.5, "bhd", "ar"), `${RLM}١,٢٣٤.٥٠٠ د.ب.${RLM}`)
  assert.equal(money(0, "bhd", "ar"), `${RLM}٠.٠٠٠ د.ب.${RLM}`)
  assert.match(money(12, "usd", "ar"), /١٢\.٠٠/)
})

test("Arabic: no output contains U+066B or U+066C, for any amount or currency", () => {
  for (const cur of ["bhd", "kwd", "omr", "sar", "aed", "usd"]) {
    for (const v of [0, 0.005, 0.5, 1, 1.8, 9.995, 12.5, 999.999, 1000, 1234567.891, -3.25]) {
      assert.doesNotMatch(money(v, cur, "ar"), ARABIC_SEPARATORS, `${cur} ${v}`)
      assert.doesNotMatch(num(v, "ar"), ARABIC_SEPARATORS, `num ${v}`)
    }
  }
})

test("Arabic: the decimal point keeps the digits in reading order (no reordering of 1.800)", () => {
  // Digits are bidi class AN and "." is CS: between two AN characters it joins the number run, so the visual order
  // is 1 . 8 0 0 as in logical order. A neutral that does not join would flip the groups.
  assert.match(money(1.8, "bhd", "ar"), /١\.٨٠٠/)
})

test("Arabic numbers: counts, stock and quantities use Arabic-Indic digits; English keeps Western digits", () => {
  assert.equal(num(2, "ar"), "٢")
  assert.equal(num(0, "ar"), "٠")
  assert.equal(num(1234, "ar"), "١,٢٣٤")
  assert.equal(num(2.5, "ar"), "٢.٥")
  assert.equal(num(null, "ar"), "")
  assert.equal(num(NaN, "ar"), "")
})

test("fmt localizes numeric values only; names and preformatted text pass through unchanged", () => {
  assert.equal(fmt("تبقّى {n}", 2, "ar"), "تبقّى ٢")
  assert.equal(fmt("Only {n} left", 2, "en"), "Only 2 left")
  assert.equal(fmt("Only {n} left", 2), "Only 2 left")
  assert.equal(fmt("طلب: {n}", "Lamp 2000", "ar"), "طلب: Lamp 2000", "a product name keeps its own digits")
  assert.equal(fmt("{n}", "$&", "ar"), "$&", "replacement patterns in names are not interpreted")
})

test("Arabic pages: prices, stock text, quantities and the cart badge use one digit system and no Arabic separators", async () => {
  const sf = await storefront()
  sf.backend.tenant.default_locale = "ar"
  for (const p of sf.backend.products) p.metadata = { title_ar: "منتج", description_ar: "وصف" }
  sf.backend.carts.cart_1 = cartFixture()
  for (const path of ["/products", "/products/in-stock-c", "/cart", "/"]) {
    const r = await sf.get(path, { lang: "ar", cookie: "fos_cart=cart_1" })
    assert.doesNotMatch(r.text, ARABIC_SEPARATORS, path)
    assert.match(r.text, /[\u0660-\u0669]\.[\u0660-\u0669]{2,3}/, `${path}: a price with a visible decimal point`)
    const badge = /class="badge">([^<]+)</.exec(r.html)
    assert.ok(badge && /^[\u0660-\u0669]+$/.test(badge[1]), `${path}: cart badge in Arabic-Indic digits`)
  }
  const pdp = await sf.get("/products/in-stock-c", { lang: "ar" })
  assert.ok(pdp.text.includes("٢.٥٠٠"), "PDP price")
  assert.ok(pdp.text.includes("٣"), "stock count in Arabic-Indic digits")
  assert.doesNotMatch(pdp.text.replace(/<[^>]*>/g, ""), /(?:تبقّى|متبقي|بقي)\s*3/, "no Western digit next to the stock text")
  const cart = await sf.get("/cart", { lang: "ar", cookie: "fos_cart=cart_1" })
  assert.match(cart.html, /<output[^>]*>٢<\/output>/, "cart line quantity")
})

test("cause: Tajawal has no glyph for the Arabic separators, but has the ASCII ones and the Arabic-Indic digits", async () => {
  const { codePoints } = await import("../helpers/font-cmap.mjs")
  const cps = codePoints(new URL("../fixtures/fonts/Tajawal-Regular.ttf", import.meta.url).pathname)
  assert.equal(cps.has(0x066b), false, "U+066B (Arabic decimal separator) is missing")
  assert.equal(cps.has(0x066c), false, "U+066C (Arabic thousands separator) is missing")
  for (const cp of [0x2e, 0x2c, ...Array.from({ length: 10 }, (_, i) => 0x660 + i), 0x62f, 0x628]) assert.equal(cps.has(cp), true, `U+${cp.toString(16)}`)
})
