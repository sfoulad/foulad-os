/**
 * QA security review of Address Intelligence v2 (defect demonstrations, expected to FAIL until fixed).
 * Every shipping_address field, including metadata.sedra_address, is writable through the standard Medusa store
 * cart update (POST /store/carts/:id { shipping_address: { ..., metadata } }), so nothing in it may be trusted
 * beyond what the server re-validates.
 */
import { Modules } from "@medusajs/framework/utils"
import { DEFAULT_SCHEMAS } from "../address/schema"
import { contributeBuildingFromOrder, storedDeliveryStatus, toMedusaAddress, type SedraAddress } from "../address/core"
import { ADDRESS_MODULE } from "../../../modules/address"

const BH = DEFAULT_SCHEMAS.bh
const complete: SedraAddress = {
  v: 1, country_code: "bh", recipient_name: "Layla QA", phone: "+97336000002", area: "Adliya", region: "CAPITAL", region_ar: null, block: "322", road: "2832", building: "9",
  flat: "3", floor: null, instructions: null, address_1: null, address_2: null, city: null, province: null, postal_code: null, address_text: "Building 9, Road 2832, Block 322",
  location: { lat: 26.21, lng: 50.6, source: "pin", accuracy_m: 20, confirmed: true, confirmed_at: "2026-11-29T00:00:00Z" },
  verification: "pin_confirmed", lookup: { source: null, attribution: null, checked_at: null },
}

function container(geoAreas: any[] = []) {
  const address = {
    listGeoAreas: jest.fn(async () => geoAreas),
    listGeoBuildings: jest.fn(async () => []),
    createGeoBuildings: jest.fn(async (x: any) => x),
    updateGeoBuildings: jest.fn(async (x: any) => x),
    listAddressSchemaConfigs: jest.fn(async () => []),
  }
  const customer = {
    listCustomerAddresses: jest.fn(async () => []),
    updateCustomerAddresses: jest.fn(async (_id: string, x: any) => x),
    createCustomerAddresses: jest.fn(async (rows: any[]) => rows.map((r, i) => ({ id: `cuaddr_${i}`, ...r }))),
  }
  const c = { resolve: (k: string) => (k === ADDRESS_MODULE ? address : k === Modules.CUSTOMER ? customer : {}) }
  return { c, address, customer }
}

describe("QA: client-written structured metadata at checkout", () => {
  it("does not accept an official-locator verification the server never produced (locator disabled)", () => {
    delete process.env.SEDRA_BH_LOCATOR
    const forged = { ...complete, verification: "verified_official", location: { ...complete.location!, source: "official_locator" } } as SedraAddress
    // A shopper can store this via the standard cart update; the merchant and driver would see "verified_official".
    expect(storedDeliveryStatus(BH, toMedusaAddress(forged)).complete).toBe(false)
  })
  it("re-validates the contact number (the official endpoint refuses an invalid phone)", () => {
    expect(storedDeliveryStatus(BH, toMedusaAddress({ ...complete, phone: "call me maybe" })).complete).toBe(false)
  })
  it("reports columns changed after the structured address was set (phone, name, flat line) as stale", () => {
    const row = toMedusaAddress(complete)
    expect(storedDeliveryStatus(BH, { ...row, phone: "+97339999999" }).reason).toBe("delivery_address_stale")
    expect(storedDeliveryStatus(BH, { ...row, first_name: "Someone", last_name: "Else" }).reason).toBe("delivery_address_stale")
  })
})

describe("QA: building cache poisoning", () => {
  it("never stores a building location outside the country (unknown block: no distance check, no bbox check)", async () => {
    // Pickup orders and warn-mode orders are snapshotted and contributed without the checkout check.
    const { c, address } = container([])
    await contributeBuildingFromOrder(c, { ...complete, block: "9999", location: { ...complete.location!, lat: 0, lng: 0 } })
    expect(address.createGeoBuildings).not.toHaveBeenCalled()
  })
  it("saving an address in the customer account does not feed the building cache (v2: only placed orders)", async () => {
    const { addAddress } = require("../account-center")
    const { c, address } = container([{ code: "322", lat: 26.21, lng: 50.6, radius_m: 300, region: "CAPITAL" }])
    await addAddress(c, "cus_1", { country_code: "bh", first_name: "Layla", phone: "+97336000002", block: "322", road: "2832", building: "9", location: { lat: 26.2101, lng: 50.6001, source: "pin", confirmed: true } })
    expect(address.createGeoBuildings).not.toHaveBeenCalled()
    expect(address.updateGeoBuildings).not.toHaveBeenCalled()
  })
})
