/** findOrderIds q: assistants match the exact order number or id only; people keep name/email search. */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

jest.mock("../scope", () => ({ TenantScope: { salesChannelIds: async () => ["sc_1"] }, assertScopedOrder: async () => undefined, vendorOrderShares: async () => null, vendorProductIds: async () => [] }))

function setup() {
  const queries: Array<{ sql: string; binds: any[] }> = []
  const pg = { raw: async (sql: string, binds: any[] = []) => { queries.push({ sql, binds }); return { rows: [] } } }
  const container = { resolve: (k: string) => (k === ContainerRegistrationKeys.PG_CONNECTION ? pg : { retrieveTenant: async () => ({ id: "ten_1", handle: "qa", name: "QA" }), listDevices: async () => [] }) }
  return { queries, container }
}

describe("findOrderIds q", () => {
  const { findOrderIds } = require("../order-queries")
  it("assistants: exact display_id or id, no ILIKE", async () => {
    const { queries, container } = setup()
    await findOrderIds({ container, tenantId: "ten_1", vendorId: null, actor: { type: "api_client" } }, { q: "#1042" }, 20, 0)
    const main = queries.find((x) => /from "order" o/.test(x.sql))!
    expect(main.sql).not.toMatch(/ilike/i)
    expect(main.sql).toContain("(o.display_id::text = ? or o.id = ?)")
    expect(main.binds).toEqual(expect.arrayContaining(["1042"]))
    expect(main.binds.some((b: any) => typeof b === "string" && b.includes("%"))).toBe(false)
  })
  it("callers without an actor are treated as assistants (restrictive default)", async () => {
    const { queries, container } = setup()
    await findOrderIds({ container, tenantId: "ten_1", vendorId: null }, { q: "layla" }, 20, 0)
    expect(queries.find((x) => /from "order" o/.test(x.sql))!.sql).not.toMatch(/ilike/i)
  })
  it("people keep order number, email and name search", async () => {
    const { queries, container } = setup()
    await findOrderIds({ container, tenantId: "ten_1", vendorId: null, actor: { type: "user" } }, { q: "Layla" }, 20, 0)
    const main = queries.find((x) => /from "order" o/.test(x.sql))!
    expect(main.sql).toMatch(/o\.email ilike \?/)
    expect(main.binds).toEqual(expect.arrayContaining(["Layla", "%Layla%"]))
  })
})
