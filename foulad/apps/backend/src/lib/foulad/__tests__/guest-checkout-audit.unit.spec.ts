/**
 * Guest checkout audit (owner G1, 2026-12-03): the platform admin sees, in one read-only report, the production businesses
 * that explicitly allow guest checkout, before customer authentication v2 is switched on for every business.
 */
// The capability catalog loads every capability module; these are not under test here (as in mcp-merchant-only).
jest.mock("../scope", () => ({ TenantScope: { salesChannelIds: async () => [], stockLocationIds: async () => [] }, tenantCategoryIds: jest.fn(), scopedProductIds: jest.fn(), assertScopedProduct: jest.fn(), assertScopedOrder: jest.fn(), vendorOrderShares: jest.fn(), vendorProductIds: jest.fn() }))
jest.mock("../push", () => ({ notifyUsers: jest.fn(async () => ({ sent: 0 })) }))
jest.mock("../onboarding/policy", () => ({ getPolicy: async () => ({ phone_requirement: "off" }) }))
import { guestCheckoutAudit } from "../guest-checkout-audit"
import { listCapabilities } from "../capabilities"
import { TENANT_MODULE } from "../../../modules/tenant"

const tenants = [
  { id: "ten_b", handle: "bakery", name: "Bakery", status: "active", settings: { checkout: { guest_checkout: true } } },
  { id: "ten_a", handle: "atelier", name: "Atelier", status: "suspended", settings: JSON.stringify({ checkout: { guest_checkout: true } }) },
  { id: "ten_c", handle: "cafe", name: "Cafe", status: "active", settings: { checkout: { guest_checkout: false } } },
  { id: "ten_d", handle: "deli", name: "Deli", status: "active", settings: {} },
  { id: "ten_e", handle: "electro", name: "Electro", status: "active", settings: null },
  { id: "ten_q", handle: "qa-shop", name: "QA Shop", status: "active", settings: { checkout: { guest_checkout: true } } },
  { id: "ten_t", handle: "demo", name: "Demo", status: "active", settings: { test_business: true, checkout: { guest_checkout: true } } },
  { id: "ten_s", handle: "stringy", name: "Stringy", status: "active", settings: { checkout: { guest_checkout: "true" } } },
]
const container = () => ({ resolve: (k: string) => { if (k === TENANT_MODULE) return { listTenants: async () => tenants }; throw new Error(`no ${k}`) } })

describe("guest checkout audit", () => {
  it("lists only production businesses whose guest checkout is explicitly true, sorted by handle; QA and test businesses are excluded", async () => {
    const r = await guestCheckoutAudit(container(), new Date("2026-12-03T20:00:00Z"))
    expect(r.businesses).toEqual([
      { id: "ten_a", handle: "atelier", name: "Atelier", status: "suspended" },
      { id: "ten_b", handle: "bakery", name: "Bakery", status: "active" },
    ])
    expect(r).toMatchObject({ generated_at: "2026-12-03T20:00:00.000Z", checked: 6, count: 2, sign_in_required_explicitly: 1, platform_default: 3 })
  })
  it("is a read-only, platform-admin-only capability (never offered to merchants or AI connections)", () => {
    const cap: any = listCapabilities().find((c: any) => c.name === "platform.guest_checkout_audit")
    expect(cap).toMatchObject({ action: "read", platformOnly: true, tenantScoped: false })
  })
})
