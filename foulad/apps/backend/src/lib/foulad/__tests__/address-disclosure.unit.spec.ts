/** Minimum-necessary disclosure to AI assistants and API clients, per capability; people's views unchanged. */
jest.mock("@medusajs/medusa/core-flows", () => ({
  createOrderFulfillmentWorkflow: jest.fn(), refundPaymentWorkflow: jest.fn(), updateCartWorkflow: jest.fn(),
  createOrderShipmentWorkflow: jest.fn(), markOrderFulfillmentAsDeliveredWorkflow: jest.fn(), updateOrderWorkflow: jest.fn(),
  getOrdersListWorkflow: () => ({ run: async () => ({ result: [order] }) }),
}))
jest.mock("../scope", () => ({ TenantScope: { salesChannelIds: async () => ["sc_1"], customerIds: async () => ["cus_1"] }, assertScopedOrder: async () => undefined, vendorOrderShares: async () => null, vendorProductIds: async () => [] }))
jest.mock("../offline-payments", () => ({ OFFLINE_PROVIDER_ID: "pp_offline", balanceOf: async () => ({ records: [] }), balanceView: () => null, recordsView: () => [], decimalsOf: () => 3, OFFLINE_METHODS: [], checkoutOfflineMethods: async () => [] }))
jest.mock("../order-queries", () => ({ orderMeta: async () => new Map(), findOrderIds: async () => ({ ids: ["order_1"], count: 1 }), orderHistory: async () => [] }))
const customerProfile = {
  customer: { id: "cus_1", first_name: "Layla", last_name: "Q.", email: "l***@example.com", phone: "*******0002", contact_masked: true, account_type: "registered" },
  relationship: { status: "active", notes: null, marketing_consent: false },
  orders: [{ id: "order_1", display_id: 7, status: "pending" }], reservations: [],
}
jest.mock("../customers", () => ({
  businessCustomer: async () => customerProfile,
  businessCustomers: async () => ({ customers: [{ ...customerProfile.customer, full_name: "Layla Q.", orders_count: 1 }], count: 1, next_cursor: null }),
  updateRelationship: async () => customerProfile,
}))
import { Modules } from "@medusajs/framework/utils"
import { assistantShipTo, withholdContact } from "../ai-disclosure"
import { isCleanupCandidate, originOf, refKey } from "../address/cache-cleanup"
import { normalizedBuildingKey } from "../address/core"

const order = {
  id: "order_1", display_id: 7, status: "pending", currency_code: "bhd", email: "layla@example.com", customer_id: "cus_1", items: [], shipping_methods: [], payment_collections: [], fulfillments: [],
  shipping_address: { first_name: "Layla", last_name: "QA", address_1: "Building 9, Road 2832, Block 322", address_2: "Flat 3", city: "Adliya", country_code: "bh", phone: "+97336000002" },
}
const person = { type: "user", id: "user_1", scopes: "*", memberships: { ten_1: "manager" }, platformAdmin: false }
const ai = { type: "api_client", id: "apic_1", scopes: ["orders:read", "customers:read"], memberships: { ten_1: "manager" }, platformAdmin: false }
const customerSvc = { listAndCountCustomers: async () => [[{ id: "cus_1", first_name: "Layla", last_name: "QA", email: "layla@example.com", phone: "+97336000002", has_account: true, created_at: "2026-11-01" }], 1] }
const container = { resolve: (k: string) => (k === Modules.CUSTOMER ? customerSvc : {}) }

function cap(name: string) {
  require("../capabilities/orders")
  require("../capabilities/merchant-ops")
  return require("../registry").getCapability(name)
}
const run = (name: string, actor: any, input: any) => cap(name).handler({ container, tenantId: "ten_1", vendorId: null, actor } as any, input)
const noPersonalData = (o: any) => expect(JSON.stringify(o)).not.toMatch(/Layla|layla|0002|\*\*\*|2832|Flat 3/)

describe("withholdContact / assistantShipTo", () => {
  it("withholds contact values and names, keeping presence booleans and everything else", () => {
    expect(withholdContact({ id: "x", email: "a@b.c", phone: null, customer_email: "a***@b.c", first_name: "A", nested: [{ last_name: "B", full_name: "A B", phone: "+973" }], name: "Product", count: 2 })).toEqual({
      id: "x", email: null, has_email: true, phone: null, has_phone: false, customer_email: null, has_customer_email: true, first_name: null,
      nested: [{ last_name: null, full_name: null, phone: null, has_phone: true }], name: "Product", count: 2,
    })
  })
  it("ship_to keeps city, province and country", () => {
    expect(assistantShipTo(order.shipping_address)).toMatchObject({ name: null, address_1: null, phone: null, has_phone: true, city: "Adliya", country_code: "bh" })
  })
})

describe("orders.list", () => {
  it("assistants: customer email withheld (has_customer_email); people: masked as before", async () => {
    const forAi = await run("orders.list", ai, { limit: 20, offset: 0 })
    expect(forAi.orders[0]).toMatchObject({ customer_email: null, has_customer_email: true, ship_to: { city: "Adliya", country_code: "bh" } })
    noPersonalData(forAi)
    const forPerson = await run("orders.list", person, { limit: 20, offset: 0 })
    expect(forPerson.orders[0].customer_email).toMatch(/^l\*+@example\.com$|\*/)
    expect(forPerson.orders[0]).not.toHaveProperty("has_customer_email")
  })
})

describe("orders.get", () => {
  it("assistants: no name, street, flat, postal code or phone; people unchanged", async () => {
    const forAi = await run("orders.get", ai, { id: "order_1" })
    expect(forAi.ship_to).toMatchObject({ name: null, address_1: null, address_2: null, postal_code: null, phone: null, has_phone: true, city: "Adliya" })
    noPersonalData(forAi)
    const forPerson = await run("orders.get", person, { id: "order_1" })
    expect(forPerson.ship_to).toMatchObject({ name: "Layla QA", address_1: "Building 9, Road 2832, Block 322", phone: "+97336000002" })
    expect(forPerson).not.toHaveProperty("has_customer_email")
  })
})

describe("customers.list / customers.get / customers.search / customers.notes.update", () => {
  it("customers.list: assistants get ids, account type and has_* only", async () => {
    const forAi = await run("customers.list", ai, { limit: 20, offset: 0 })
    expect(forAi.customers[0]).toEqual({ id: "cus_1", first_name: null, last_name: null, email: null, has_email: true, phone: null, has_phone: true, has_account: true, created_at: "2026-11-01" })
    const forPerson = await run("customers.list", person, { limit: 20, offset: 0 })
    expect(forPerson.customers[0]).toEqual({ id: "cus_1", first_name: "Layla", last_name: "Q.", email: expect.stringContaining("*"), phone: expect.stringContaining("*"), has_account: true, created_at: "2026-11-01" })
  })
  for (const [name, input] of [["customers.get", { customer_id: "cus_1" }], ["customers.search", { limit: 25 }], ["customers.notes.update", { customer_id: "cus_1", notes: null }]] as const) {
    it(`${name}: assistants get no names or contact values; people unchanged`, async () => {
      const forAi = await run(name, ai, input)
      noPersonalData(forAi)
      expect(JSON.stringify(forAi)).toMatch(/"has_email":true/)
      const forPerson = await run(name, person, input)
      expect(JSON.stringify(forPerson)).toContain("Layla")
      expect(JSON.stringify(forPerson)).not.toContain("has_email")
    })
  }
})

describe("building cache cleanup: selection predicate", () => {
  const row = (over: any = {}) => ({ id: "gbld_1", country_code: "bh", key: "322|2832|9", status: "single", source: "pin", ...over })
  const none = new Set<string>()
  it("selects only live v1 anonymous/account-save entries that nothing references", () => {
    expect(isCleanupCandidate(row(), none)).toBe(true)
    expect(isCleanupCandidate(row({ status: "confirmed" }), none)).toBe(true)
    expect(isCleanupCandidate(row({ status: "disputed" }), none)).toBe(true)
  })
  it("preserves official/verified, v2 order and branch entries, soft-deleted rows and anything referenced", () => {
    expect(isCleanupCandidate(row({ status: "official" }), none)).toBe(false)
    expect(isCleanupCandidate(row({ source: "official_locator", status: "confirmed" }), none)).toBe(false)
    expect(isCleanupCandidate(row({ source: "order_delivery" }), none)).toBe(false)
    expect(isCleanupCandidate(row({ source: "merchant_branch" }), none)).toBe(false)
    expect(isCleanupCandidate(row({ deleted_at: new Date() }), none)).toBe(false)
    expect(isCleanupCandidate(row({ status: "confirmed" }), new Set([refKey("bh", "322|2832|9")!]))).toBe(false)
    expect(isCleanupCandidate(row(), new Set([refKey("sa", "322|2832|9")!]))).toBe(true)
  })
  it("references are matched on the normalized key (Arabic digits, leading zeros)", () => {
    expect(normalizedBuildingKey({ block: "٣٢٢", road: "02832", building: 9 })).toBe("322|2832|9")
    expect(normalizedBuildingKey({ block: "322", road: null, building: "9" })).toBeNull()
  })
  it("the audit changes nothing; cleanup soft-deletes only unreferenced v1 rows and only when applied", async () => {
    const { auditBuildingCache, cleanupBuildingCache } = require("../address/cache-cleanup")
    const { ContainerRegistrationKeys } = require("@medusajs/framework/utils")
    const { ADDRESS_MODULE } = require("../../../modules/address")
    const rows = [row({ id: "a" }), row({ id: "b", key: "428|2801|5" }), row({ id: "c", status: "official" }), row({ id: "d", key: "100|1|1", source: "order_delivery" }), row({ id: "e", key: "200|2|2" }), row({ id: "f", key: "300|3|3" })]
    const svc = { listGeoBuildings: jest.fn(async () => rows), softDeleteGeoBuildings: jest.fn(), updateGeoBuildings: jest.fn(), deleteGeoBuildings: jest.fn() }
    const refRows = (sql: string): any[] =>
      sql.includes('from "order_address"') ? [{ country_code: "bh", metadata: { sedra_address: { block: "322", road: "2832", building: "9" } } }]
        : sql.includes('from "customer_address"') ? [{ country_code: "BH", metadata: { block: "428", road: "2801", building: "5" } }]
        : sql.includes('from "stock_location"') ? [{ metadata: { sedra_address: { country_code: "bh", block: "200", road: "2", building: "2" } } }]
        : []
    const pg = { raw: jest.fn(async (sql: string) => ({ rows: refRows(sql) })) }
    const c = { resolve: (k: string) => (k === ADDRESS_MODULE ? svc : k === ContainerRegistrationKeys.PG_CONNECTION ? pg : {}) }
    const audit = await auditBuildingCache(c)
    expect(audit.would_soft_delete.count).toBe(1)
    expect(audit.candidate_ids).toEqual(["f"])
    expect(JSON.stringify(audit.would_soft_delete)).not.toContain("300|3|3")
    expect((await cleanupBuildingCache(c, { apply: false })).applied).toBe(false)
    expect(svc.softDeleteGeoBuildings).not.toHaveBeenCalled()
    expect(svc.updateGeoBuildings).not.toHaveBeenCalled()
    expect(svc.deleteGeoBuildings).not.toHaveBeenCalled()
    expect(await cleanupBuildingCache(c, { apply: true })).toMatchObject({ applied: true, soft_deleted: 1 })
    expect(svc.softDeleteGeoBuildings).toHaveBeenCalledWith(["f"])
    expect(svc.deleteGeoBuildings).not.toHaveBeenCalled()
  })

  it("fails closed when a reference query fails (never deletes more)", async () => {
    const { cleanupBuildingCache } = require("../address/cache-cleanup")
    const { ContainerRegistrationKeys } = require("@medusajs/framework/utils")
    const { ADDRESS_MODULE } = require("../../../modules/address")
    const svc = { listGeoBuildings: jest.fn(async () => [row()]), softDeleteGeoBuildings: jest.fn() }
    const pg = { raw: jest.fn(async () => { throw new Error("relation missing") }) }
    const c = { resolve: (k: string) => (k === ADDRESS_MODULE ? svc : k === ContainerRegistrationKeys.PG_CONNECTION ? pg : {}) }
    await expect(cleanupBuildingCache(c, { apply: true })).rejects.toThrow()
    expect(svc.softDeleteGeoBuildings).not.toHaveBeenCalled()
  })

  it("labels origins for the dry-run summary", () => {
    expect(originOf(row())).toBe("v1_anonymous_or_account_save")
    expect(originOf(row({ source: "order_delivery" }))).toBe("order_delivery")
    expect(originOf(row({ status: "official" }))).toBe("official")
  })
})
