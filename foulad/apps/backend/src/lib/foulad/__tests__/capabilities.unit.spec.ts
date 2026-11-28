jest.mock("../scope", () => ({ TenantScope: {}, tenantCategoryIds: jest.fn(), scopedProductIds: jest.fn(), assertScopedProduct: jest.fn(), assertScopedOrder: jest.fn(), vendorOrderShares: jest.fn(), vendorProductIds: jest.fn() }))
import { describeCapability, listCapabilities } from "../capabilities"

describe("capability registry", () => {
  const caps = listCapabilities()
  it("registers the full catalog", () => {
    expect(caps.length).toBeGreaterThanOrEqual(30)
  })
  it("exposes no raw database, shell or command execution", () => {
    for (const c of caps) expect(c.name).not.toMatch(/sql|shell|exec|raw|command|eval/i)
  })
  it("every sensitive capability has a preview and requires manager+", () => {
    for (const c of caps.filter((c) => c.action === "sensitive")) {
      expect(typeof c.preview).toBe("function")
      expect(["manager", "owner"]).toContain(c.minRole)
    }
  })
  it("refunds, deletions and bulk price changes are sensitive", () => {
    const byName = Object.fromEntries(caps.map((c) => [c.name, c]))
    for (const n of ["orders.refund", "catalog.products.delete", "catalog.prices.bulk_update"]) expect(byName[n].action).toBe("sensitive")
  })
  it("every capability produces a strict JSON Schema object", () => {
    for (const c of caps) {
      const d = describeCapability(c)
      expect(d.input_schema.type).toBe("object")
      expect(d.input_schema.additionalProperties).toBe(false)
    }
  })
  it("team management is human-only", () => {
    for (const c of caps.filter((c) => c.name.startsWith("team."))) expect(c.humanOnly).toBe(true)
  })
  it("operator-only capabilities are not vendor-aware", () => {
    const byName = Object.fromEntries(caps.map((c) => [c.name, c]))
    for (const n of ["customers.list", "promotions.create", "orders.refund", "marketplace.vendors.list", "storefront.content.update", "operations.audit_log"]) expect(byName[n].vendorAware).toBeFalsy()
  })
  it("write capabilities are tenant scoped", () => {
    for (const c of caps.filter((c) => c.action !== "read")) expect(c.tenantScoped).toBe(true)
  })
})
