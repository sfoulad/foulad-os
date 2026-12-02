import { recipientsFor } from "../push"

const tenants = {
  listPlatformAdmins: async () => [{ user_id: "admin1" }],
  listTenantMembers: async () => [{ actor_id: "owner1", vendor_id: null }],
}
const container = (testTenant: boolean) => ({
  resolve: (k: string) => (k === "__pg_connection__" ? { raw: async () => ({ rows: testTenant ? [{ id: "t1" }] : [] }) } : tenants),
})

describe("recipientsFor and test businesses", () => {
  it("a real business notifies platform administrators and its managers", async () => {
    expect(await recipientsFor(container(false), "t1")).toEqual(["admin1", "owner1"])
  })
  it("a test business notifies its own members only, never platform administrators", async () => {
    expect(await recipientsFor(container(true), "t1")).toEqual(["owner1"])
  })
})
