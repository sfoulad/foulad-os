/**
 * QA final review of D2 (defect demonstration, expected to FAIL until fixed). assertAssistantLookup lets an assistant
 * pass an all-digit "order number" (ORDER_LOOKUP), but findOrderIds still matches that text against customer emails
 * and names with ILIKE '%q%'. An assistant can therefore probe digits inside customer emails (for example a phone
 * number or birth year used in an address) and learn which orders belong to that person. For assistants the
 * query must match the order number / id only.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

jest.mock("../scope", () => ({ TenantScope: { salesChannelIds: async () => ["sc_1"] }, assertScopedOrder: async () => undefined, vendorOrderShares: async () => null, vendorProductIds: async () => [] }))

describe("QA: assistant order lookup matches the order number only", () => {
  it("orders.list for an AI connection never sends q to an email or name ILIKE", async () => {
    const queries: Array<{ sql: string; binds: any[] }> = []
    const pg = { raw: async (sql: string, binds: any[] = []) => { queries.push({ sql, binds }); return { rows: [] } } }
    const container = { resolve: (k: string) => (k === ContainerRegistrationKeys.PG_CONNECTION ? pg : { retrieveTenant: async () => ({ id: "ten_1", handle: "qa", name: "QA" }), listDevices: async () => [] }) }
    require("../capabilities/orders")
    const { getCapability } = require("../registry")
    const ai = { type: "api_client", id: "apic_1", scopes: ["orders:read"], memberships: { ten_1: "manager" }, platformAdmin: false }
    await getCapability("orders.list").handler({ container, tenantId: "ten_1", vendorId: null, actor: ai } as any, { q: "36000002", limit: 20, offset: 0 })
    const searched = queries.find((x) => /ilike/i.test(x.sql) && x.binds.some((b) => typeof b === "string" && b.includes("36000002") && b.includes("%")))
    expect(searched ? "q was matched against customer emails/names with ILIKE" : null).toBeNull()
  })
})
