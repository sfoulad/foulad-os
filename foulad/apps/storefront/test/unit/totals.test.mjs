/** SFX-02: every page's lines add up to its total; one VAT-inclusive price from product page to order. */
import test from "node:test"
import assert from "node:assert/strict"
import { load, storefront, cartFixture, visibleText } from "../helpers/harness.mjs"

const { displayTotals } = await load("views.tsx")

const num = (s) => Number(String(s).replace(/[^\d.]/g, ""))
/** Rows of the first .totals block: [[label, amount|text], ...] plus the VAT note. */
function totalsOf(html) {
  const block = /<div class="totals">([\s\S]*?)<\/div><\/(?:div|aside)>/.exec(html)?.[1] ?? ""
  const rows = [...block.matchAll(/<div(?: class="grand")?><span>([^<]+)<\/span><span class="price">([\s\S]*?)<\/span><\/div>/g)].map((m) => [m[1], visibleText(m[2])])
  const vat = /class="small muted vat-note">([^<]+)</.exec(block)?.[1] ?? null
  return { rows, vat }
}
const sumCheck = ({ rows }) => {
  const get = (label) => rows.find((r) => r[0] === label)?.[1]
  const sub = num(get("Subtotal")), disc = get("Discount") ? num(get("Discount")) : 0
  const del = /\d/.test(get("Delivery") ?? "") ? num(get("Delivery")) : 0
  return { sub, disc, del, total: num(get("Total")) }
}

test("displayTotals: lines add up to the total for every combination", () => {
  for (const f of [cartFixture(), cartFixture({ withShipping: true, shipping: 1.5 }), cartFixture({ discount: 2.2 }), cartFixture({ withShipping: true, shipping: 3, discount: 1.1 })]) {
    const d = displayTotals(f)
    assert.equal(Math.round((d.subtotal - d.discount + d.shipping) * 1000), Math.round(d.total * 1000), JSON.stringify(d))
    assert.ok(d.vat > 0)
  }
})

test("cart: VAT-inclusive lines, delivery 'at checkout' (not a zero), VAT stated under the total, sums match", async () => {
  const sf = await storefront()
  sf.backend.carts.cart_1 = cartFixture()
  const { html } = await sf.get("/cart", { cookie: "fos_cart=cart_1" })
  const t = totalsOf(html)
  assert.deepEqual(t.rows.map((r) => r[0]), ["Subtotal", "Delivery", "Total"], "no VAT row added on top")
  assert.equal(t.rows[1][1], "At checkout")
  const s = sumCheck(t)
  assert.equal(s.sub, 24.75)
  assert.equal(Math.round((s.sub - s.disc + s.del) * 1000), Math.round(s.total * 1000))
  assert.match(t.vat, /^Includes VAT BHD\s2\.250$/)
  assert.match(visibleText(html), /in stock a BHD 11\.000/, "unit price includes VAT")
})

test("checkout and confirmation: the same subtotal definition, and the lines add up with delivery and discount", async () => {
  const sf = await storefront()
  const cart = cartFixture({ withShipping: true, shipping: 1.5, discount: 2 })
  cart.email = "a@b.test"
  cart.shipping_address = { address_1: "Road 1", city: "Manama" }
  cart.metadata = { sedra_checkout: { mode: "delivery", name: "Sara", option_id: "so_standard", provider: "sandbox:success" } }
  sf.backend.carts.cart_1 = cart
  const co = await sf.get("/checkout", { cookie: "fos_cart=cart_1" })
  const s = sumCheck(totalsOf(co.html))
  assert.deepEqual(s, { sub: 24.75, disc: 2, del: 1.65, total: 24.4 })
  // Review lines (VAT-inclusive, before discount) add up to the subtotal.
  const review = /<table class="lines">([\s\S]*?)<\/table>/.exec(co.html)[1]
  const lines = [...review.matchAll(/<td class="price">([^<]+)<\/td>/g)].map((m) => num(m[1]))
  assert.equal(Math.round(lines.reduce((a, b) => a + b, 0) * 1000), Math.round(s.sub * 1000))

  sf.backend.orders.order_1 = { ...cart, id: "order_1", display_id: 7 }
  const conf = await sf.get("/order/order_1", { cookie: "fos_last_order=order_1" })
  assert.deepEqual(sumCheck(totalsOf(conf.html)), s, "confirmation shows the same figures")
})

test("product price equals the cart line price for the same variant (VAT included)", async () => {
  const sf = await storefront()
  const pdp = await sf.get("/products/in-stock-a")
  assert.match(pdp.html, /<div class="price big">BHD\s11\.000<\/div>/)
  const list = await sf.get("/products")
  assert.match(visibleText(list.html), /in stock a BHD 11\.000/)
  sf.backend.carts.cart_1 = cartFixture()
  const cart = await sf.get("/cart", { cookie: "fos_cart=cart_1" })
  assert.match(visibleText(cart.html), /in stock a BHD 11\.000/)
  assert.ok(sf.backend.calls.some((c) => c.path.startsWith("/store/products?") && c.path.includes("country_code=bh")), "prices are requested with the tax context")
})

test("delivery fees are shown on the same VAT-inclusive basis as the delivery line", async () => {
  const sf = await storefront()
  const pdp = await sf.get("/products/in-stock-a")
  assert.match(visibleText(pdp.html), /Standard · BHD 1\.100/)
})
