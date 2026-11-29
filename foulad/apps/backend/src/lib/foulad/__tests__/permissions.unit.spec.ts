import { hasPermission, permissionFor, withOverride } from "../permissions"

describe("business permissions", () => {
  it("defaults follow roles; owners always hold them", () => {
    expect(permissionFor("manager", undefined, "payments.record")).toBe(true)
    expect(permissionFor("operator", undefined, "payments.record")).toBe(false)
    expect(permissionFor("manager", undefined, "payments.reverse")).toBe(false)
    expect(permissionFor("owner", false, "payments.reverse")).toBe(true)
    expect(permissionFor(null, true, "payments.record")).toBe(false)
  })
  it("owners grant or withdraw per member; null returns to the default", () => {
    const t: any = { id: "ten_1", settings: {} }
    t.settings.permission_overrides = withOverride(t, "payments.record", "user_op", true)
    const op: any = { type: "user", id: "user_op", platformAdmin: false, scopes: "*", memberships: { ten_1: "operator" } }
    expect(hasPermission(op, t, "payments.record")).toBe(true)
    t.settings.permission_overrides = withOverride(t, "payments.record", "user_op", null)
    expect(hasPermission(op, t, "payments.record")).toBe(false)
    const mgr: any = { ...op, id: "user_m", memberships: { ten_1: "manager" } }
    t.settings.permission_overrides = withOverride(t, "payments.record", "user_m", false)
    expect(hasPermission(mgr, t, "payments.record")).toBe(false)
  })
  it("machine credentials never hold people permissions", () => {
    const ai: any = { type: "api_client", id: "apic_1", platformAdmin: false, scopes: "*", memberships: { ten_1: "owner" } }
    expect(hasPermission(ai, { id: "ten_1", settings: {} }, "payments.record")).toBe(false)
  })
})
