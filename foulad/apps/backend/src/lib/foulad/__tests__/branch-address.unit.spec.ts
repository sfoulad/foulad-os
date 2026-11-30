/** inventory.stock_locations.list returns each branch's saved structured address (additive, Sedra Apple branch editor). */
jest.mock("../scope", () => ({ TenantScope: { stockLocationIds: async () => ["sloc_1", "sloc_2"] }, scopedProductIds: jest.fn(), assertScopedProduct: jest.fn(), assertScopedOrder: jest.fn(), vendorOrderShares: jest.fn(), vendorProductIds: jest.fn() }))
import { Modules } from "@medusajs/framework/utils"
import { ADDRESS_MODULE } from "../../../modules/address"

const branchAddress = {
  v: 1, country_code: "bh", recipient_name: null, phone: "+97317000000", area: "Seef", region: "CAPITAL", region_ar: null, block: "428", road: "2801", building: "5",
  flat: null, floor: null, instructions: null, address_1: null, address_2: null, city: null, province: null, postal_code: null, address_text: "Building 5, Road 2801, Block 428, Seef",
  location: { lat: 26.2318, lng: 50.5379, source: "pin", accuracy_m: 20, confirmed: true, confirmed_at: "2026-11-29T00:00:00Z" }, verification: "pin_confirmed",
  lookup: { source: "block_centre", attribution: null, checked_at: null },
}
const locs = [
  { id: "sloc_1", name: "Seef branch", address: { city: "Seef", country_code: "BH" }, metadata: { kind: "shop", sedra_address: branchAddress } },
  { id: "sloc_2", name: "Warehouse", address: { city: "Manama", country_code: "BH" }, metadata: {} },
]
const container = { resolve: (k: string) => (k === Modules.STOCK_LOCATION ? { listStockLocations: async () => locs } : k === ADDRESS_MODULE ? { listAddressSchemaConfigs: async () => [] } : {}) }

describe("inventory.stock_locations.list branch addresses", () => {
  const run = (actor: any) => {
    require("../capabilities/inventory")
    return require("../registry").getCapability("inventory.stock_locations.list").handler({ container, tenantId: "ten_1", vendorId: null, actor } as any, {})
  }
  for (const actor of [{ type: "user", id: "user_1" }, { type: "api_client", id: "apic_1" }]) {
    it(`returns the saved structured address and readiness (${actor.type})`, async () => {
      const [a, b] = await run(actor)
      // Existing fields unchanged; new fields are additive.
      expect(a).toEqual({ id: "sloc_1", name: "Seef branch", city: "Seef", country_code: "BH", kind: "shop", sedra_address: branchAddress, address_ready: true, address_missing: [] })
      expect(b).toEqual({ id: "sloc_2", name: "Warehouse", city: "Manama", country_code: "BH", kind: "warehouse", sedra_address: null, address_ready: false, address_missing: null })
    })
  }
  it("reports what a branch address still lacks", async () => {
    const { locationReadiness } = require("../address/core")
    const { DEFAULT_SCHEMAS } = require("../address/schema")
    expect(locationReadiness(DEFAULT_SCHEMAS.bh, { ...branchAddress, road: null, location: null })).toEqual({ address_ready: false, address_missing: ["road", "location"] })
  })
})
