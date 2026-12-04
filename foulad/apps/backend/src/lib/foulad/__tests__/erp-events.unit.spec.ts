import { buildCapturedEvent, buildInvoicedEvent, capturedEventId, invoicedEventId, localDate, roundMoney } from "../erp/events"
import { erpBusinessId } from "../erp/business"
import { ERP_BUSINESS_ID_RE } from "../erp/client"
import { actorFrom, backoffMs, ERP_BACKOFF_BASE_MS, ERP_BACKOFF_MAX_MS, erpSyncEnabled } from "../erp/outbox"

const order = (over: any = {}) => ({
  id: "order_01ABC", currency_code: "bhd", created_at: "2026-12-03T22:30:00.000Z", customer_id: "cus_1", total: 11.55,
  customer: { first_name: "Test", last_name: "Shopper" },
  items: [
    { id: "ordli_1", quantity: 2, variant_id: "variant_1", variant_sku: "SYN-WIDGET", subtotal: 9.99, discount_subtotal: 0, tax_total: 0.999 },
    { id: "ordli_2", quantity: 3, variant_id: "variant_2", variant_sku: null, subtotal: 1, discount_subtotal: 0.1, tax_total: 0.09 },
  ],
  shipping_methods: [{ amount: 0.5 }],
  ...over,
})

describe("ERP business id", () => {
  it("is stable, matches the gateway rule and differs per tenant", () => {
    const a = erpBusinessId("ten_01KABCDEF"), b = erpBusinessId("ten_01KABCDEG")
    expect(a).toBe(erpBusinessId("ten_01KABCDEF"))
    expect(a).toMatch(ERP_BUSINESS_ID_RE)
    expect(a).toHaveLength(32)
    expect(a).not.toBe(b)
    expect(a).not.toContain("ten_")
  })
})

describe("order.invoiced", () => {
  it("uses the deterministic id, net prices in BHD fils and the sku fallback to the variant id", () => {
    const r = buildInvoicedEvent(order(), { timeZone: "Asia/Bahrain", vatRegistered: true })
    expect(r.ok).toBe(true)
    const ev = (r as any).event
    expect(ev.event_id).toBe("ord_order_01ABC:invoiced")
    expect(ev.event_id).toBe(invoicedEventId("order_01ABC"))
    expect(ev.type).toBe("order.invoiced")
    expect(ev.date).toBe("2026-12-04") // 22:30 UTC is the next day in Bahrain
    expect(ev.lines).toEqual([{ sku: "SYN-WIDGET", qty: 2, price: 4.995 }, { sku: "variant_2", qty: 3, price: 0.3 }])
    expect(ev.customer_id).toBe("cus_1")
    expect(ev.walkin_key).toBeUndefined()
    expect(ev.core).toMatchObject({ currency: "bhd", vat_registered: true, item_tax_total: 1.089, discount_total: 0.1, shipping_total: 0.5 })
  })
  it("sends a walk-in key with a generic name when there is no customer", () => {
    const ev = (buildInvoicedEvent(order({ customer_id: null, customer: null }), { vatRegistered: false }) as any).event
    expect(ev.walkin_key).toBe("walkin")
    expect(ev.customer_id).toBeUndefined()
    expect(ev.customer_name).toBe("Walk-in customer")
  })
  it("never includes contact details", () => {
    const s = JSON.stringify(buildInvoicedEvent(order({ email: "x@example.com", shipping_address: { phone: "+97333334444" } }), { vatRegistered: false }))
    expect(s).not.toContain("example.com")
    expect(s).not.toContain("3333")
  })
  it("refuses currencies other than BHD and empty orders", () => {
    expect(buildInvoicedEvent(order({ currency_code: "usd" }), { vatRegistered: false })).toEqual({ ok: false, reason: "unsupported_currency" })
    expect(buildInvoicedEvent(order({ items: [] }), { vatRegistered: false })).toEqual({ ok: false, reason: "no_lines" })
  })
  it("falls back to the adjustments when discount_subtotal is absent", () => {
    const ev = (buildInvoicedEvent(order({ items: [{ id: "l", quantity: 1, variant_id: "v", subtotal: 2, adjustments: [{ amount: 0.5 }] }] }), { vatRegistered: false }) as any).event
    expect(ev.lines[0].price).toBe(1.5)
  })
})

describe("payment.captured", () => {
  it("sums the captures for the order", () => {
    const r = buildCapturedEvent({ id: "pay_1", currency_code: "bhd", amount: 10, provider_id: "pp_sedra_sandbox", captures: [{ amount: 5.4945, created_at: "2026-12-04T08:00:00Z" }] }, "order_01ABC", {})
    expect(r).toEqual({ ok: true, event: { type: "payment.captured", event_id: "pay_pay_1:captured", order_id: "order_01ABC", date: "2026-12-04", amount: 5.495, core: { currency: "bhd", provider_id: "pp_sedra_sandbox" } } })
    expect(capturedEventId("pay_1")).toBe("pay_pay_1:captured")
  })
  it("refuses other currencies and zero amounts", () => {
    expect(buildCapturedEvent({ id: "p", currency_code: "sar", amount: 1 }, "o", {}).ok).toBe(false)
    expect(buildCapturedEvent({ id: "p", currency_code: "bhd", amount: 0 }, "o", {}).ok).toBe(false)
  })
})

describe("helpers", () => {
  it("rounds money to the currency's decimals", () => {
    expect(roundMoney(1.0005, "bhd")).toBe(1.001)
    expect(roundMoney(4.995, "bhd")).toBe(4.995)
    expect(roundMoney(1.005, "usd")).toBe(1.01)
  })
  it("dates in the business timezone, falling back to Bahrain for a bad zone", () => {
    expect(localDate("2026-12-03T21:00:00Z", "Asia/Bahrain")).toBe("2026-12-04")
    expect(localDate("2026-12-03T21:00:00Z", "Not/AZone")).toBe("2026-12-04")
  })
  it("attributes the actor from created_by", () => {
    expect(actorFrom("user:user_1", "c1")).toEqual({ type: "user", id: "user_1", correlation_id: "c1" })
    expect(actorFrom("api_client:apic_1")).toEqual({ type: "ai", id: "apic_1", correlation_id: null })
    expect(actorFrom("user_2")).toEqual({ type: "user", id: "user_2", correlation_id: null })
    expect(actorFrom(undefined)).toEqual({ type: "system", id: null, correlation_id: null })
  })
  it("backs off exponentially with a cap", () => {
    expect(backoffMs(1, () => 0)).toBe(ERP_BACKOFF_BASE_MS)
    expect(backoffMs(2, () => 0)).toBe(2 * ERP_BACKOFF_BASE_MS)
    expect(backoffMs(4, () => 0)).toBe(8 * ERP_BACKOFF_BASE_MS)
    expect(backoffMs(40, () => 0)).toBe(ERP_BACKOFF_MAX_MS)
    expect(backoffMs(1, () => 1)).toBe(1.2 * ERP_BACKOFF_BASE_MS)
  })
  it("is off unless SEDRA_ERP_SYNC is set", () => {
    expect(erpSyncEnabled({})).toBe(false)
    expect(erpSyncEnabled({ SEDRA_ERP_SYNC: "0" })).toBe(false)
    expect(erpSyncEnabled({ SEDRA_ERP_SYNC: "1" })).toBe(true)
  })
})
