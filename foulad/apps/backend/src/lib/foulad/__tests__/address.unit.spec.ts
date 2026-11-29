jest.mock("../scope", () => ({ TenantScope: {}, assertScopedOrder: jest.fn() }))
jest.mock("../onboarding/policy", () => ({ getPolicy: jest.fn(async () => ({ delivery_address_enforcement: "enforce" })) }))
import { assertScopedOrder } from "../scope"
import { DEFAULT_SCHEMAS } from "../address/schema"
import { contributeBuildingFromOrder, storedDeliveryStatus, toMedusaAddress, type SedraAddress } from "../address/core"
import { createLocationShare, deliveryAddressCheck, listLocationShares, revokeLocationShare } from "../address/delivery"
import { ADDRESS_MODULE } from "../../../modules/address"

const BH = DEFAULT_SCHEMAS.bh
const complete: SedraAddress = {
  v: 1, country_code: "bh", recipient_name: "Layla QA", phone: "+97336000002", area: "Adliya", region: "CAPITAL", region_ar: null, block: "322", road: "2832", building: "9",
  flat: "3", floor: null, instructions: null, address_1: null, address_2: null, city: null, province: null, postal_code: null, address_text: "Building 9, Road 2832, Block 322",
  location: { lat: 26.21, lng: 50.6, source: "pin", accuracy_m: 20, confirmed: true, confirmed_at: "2026-11-29T00:00:00Z" },
  verification: "pin_confirmed", lookup: { source: null, attribution: null, checked_at: null },
}
const rowOf = (a: SedraAddress, extra: Record<string, any> = {}) => ({ ...toMedusaAddress(a, extra) })

describe("stored delivery address (checkout enforcement)", () => {
  it("accepts a complete structured Bahrain address with a confirmed pin", () => {
    expect(storedDeliveryStatus(BH, rowOf(complete))).toMatchObject({ complete: true, reason: null })
  })

  it("does not trust a client-written sedra_address_complete flag", () => {
    // Standard Medusa store cart update accepts shipping_address.metadata; a forged flag must not pass enforcement.
    const forged = { country_code: "bh", address_1: "somewhere", metadata: { sedra_address_complete: true } }
    expect(storedDeliveryStatus(BH, forged)).toMatchObject({ complete: false, reason: "delivery_address_incomplete" })
    const forgedStructured = rowOf({ ...complete, building: null, location: null }, { sedra_address_complete: true })
    expect(storedDeliveryStatus(BH, forgedStructured)).toMatchObject({ complete: false, reason: "delivery_address_incomplete" })
  })

  it("requires a confirmed pin from a person or an official source", () => {
    for (const location of [null, { ...complete.location!, confirmed: false }, { ...complete.location!, source: "block_centre" }, { ...complete.location!, source: "legacy" }, { ...complete.location!, lat: 10 }]) {
      expect(storedDeliveryStatus(BH, rowOf({ ...complete, location } as any)).complete).toBe(false)
    }
  })

  it("rejects malformed structured fields", () => {
    expect(storedDeliveryStatus(BH, rowOf({ ...complete, block: "32x" })).complete).toBe(false)
  })

  it("reports a structured address whose columns were changed afterwards as stale", () => {
    expect(storedDeliveryStatus(BH, { ...rowOf(complete), address_1: "Another street" })).toMatchObject({ complete: false, reason: "delivery_address_stale" })
    expect(storedDeliveryStatus(BH, { ...rowOf(complete), country_code: "sa" })).toMatchObject({ complete: false, reason: "delivery_address_stale" })
  })

  it("keeps unstructured addresses valid where no map location is required, and missing addresses fail", () => {
    const intl = { ...DEFAULT_SCHEMAS.default, country_code: "gb" }
    expect(storedDeliveryStatus(intl, { country_code: "gb", address_1: "1 High St", city: "London", metadata: {} }).complete).toBe(true)
    expect(storedDeliveryStatus(BH, { country_code: "bh", address_1: "Somewhere in Manama", city: "Manama", metadata: {} }).complete).toBe(false)
    expect(storedDeliveryStatus(BH, null)).toMatchObject({ complete: false, reason: "delivery_address_missing" })
  })
})

function container(opts: { cart?: any; shares?: any[] } = {}) {
  const address = {
    listLocationShares: jest.fn(async () => opts.shares ?? []),
    updateLocationShares: jest.fn(async (x: any) => x),
    createLocationShares: jest.fn(async (x: any) => ({ id: "lsh_1", ...x })),
    listGeoAreas: jest.fn(async () => []),
    listGeoBuildings: jest.fn(async () => []),
    createGeoBuildings: jest.fn(async (x: any) => x),
    updateGeoBuildings: jest.fn(async (x: any) => x),
    listAddressSchemaConfigs: jest.fn(async () => []),
  }
  const query = { graph: jest.fn(async () => ({ data: opts.cart ? [opts.cart] : [] })) }
  const c = { resolve: (k: string) => (k === ADDRESS_MODULE ? address : k === "query" ? query : {}) }
  return { c, address, query }
}

describe("checkout guard", () => {
  it("refuses a forged completeness flag in enforce mode", async () => {
    const { c } = container({ cart: { id: "cart_1", shipping_address: { country_code: "bh", address_1: "x", metadata: { sedra_address_complete: true } }, shipping_methods: [{ shipping_option: { data: {}, type: { code: "delivery" } } }] } })
    await expect(deliveryAddressCheck(c, "cart_1")).resolves.toMatchObject({ ok: false, reason: "delivery_address_incomplete" })
  })
  it("passes a complete structured address", async () => {
    const { c } = container({ cart: { id: "cart_1", shipping_address: rowOf(complete, { sedra_address_complete: true }), shipping_methods: [{ shipping_option: { data: {}, type: { code: "delivery" } } }] } })
    await expect(deliveryAddressCheck(c, "cart_1")).resolves.toMatchObject({ ok: true })
  })
})

describe("location shares: tenant and vendor isolation", () => {
  beforeEach(() => (assertScopedOrder as jest.Mock).mockReset())

  it("list and revoke check the order belongs to the caller's business and vendor, and revoke is bound to the order", async () => {
    const { c, address } = container({ shares: [{ id: "lsh_1" }] })
    await listLocationShares(c, { tenantId: "ten_1", vendorId: "ven_1" }, "order_1")
    expect(assertScopedOrder).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "ten_1", vendorId: "ven_1" }), "order_1")
    await revokeLocationShare(c, { tenantId: "ten_1", vendorId: "ven_1" }, "order_1", "lsh_1")
    expect(address.listLocationShares).toHaveBeenLastCalledWith({ id: "lsh_1", tenant_id: "ten_1", order_id: "order_1" }, { take: 1 })
  })

  it("a vendor-scoped manager cannot share or revoke another vendor's order", async () => {
    ;(assertScopedOrder as jest.Mock).mockRejectedValue(Object.assign(new Error("Order not found in this business"), { code: "not_found" }))
    const { c, address } = container()
    await expect(createLocationShare(c, { type: "user", id: "user_1" }, { tenantId: "ten_1", vendorId: "ven_2" }, "order_1", {})).rejects.toThrow(/not found/)
    await expect(revokeLocationShare(c, { tenantId: "ten_1", vendorId: "ven_2" }, "order_1", "lsh_1")).rejects.toThrow(/not found/)
    expect(address.createLocationShares).not.toHaveBeenCalled()
    expect(address.updateLocationShares).not.toHaveBeenCalled()
  })

  it("AI assistants and API keys cannot create share links", async () => {
    const { c } = container()
    await expect(createLocationShare(c, { type: "api_key", id: "key_1" }, { tenantId: "ten_1" }, "order_1", {})).rejects.toThrow(/person/)
  })
})

describe("building cache contributions", () => {
  it("only confirmed person-placed pins from orders contribute", async () => {
    const { c, address } = container()
    await contributeBuildingFromOrder(c, { ...complete, location: { ...complete.location!, confirmed: false } })
    await contributeBuildingFromOrder(c, { ...complete, location: { ...complete.location!, source: "legacy" } })
    await contributeBuildingFromOrder(c, null)
    expect(address.createGeoBuildings).not.toHaveBeenCalled()
    await contributeBuildingFromOrder(c, complete)
    expect(address.createGeoBuildings).toHaveBeenCalledWith(expect.objectContaining({ country_code: "bh", key: "322|2832|9", status: "single" }))
  })
})
