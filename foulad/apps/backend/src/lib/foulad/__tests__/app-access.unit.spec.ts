jest.mock("../actor", () => ({ actorFromUser: jest.fn() }))
import { generateInviteCode, hashInviteCode } from "../invites"
import { vendorScopeIn, type Actor } from "../authz"
import { verifyDev } from "../app-auth"

describe("invite codes", () => {
  it("are human-friendly, unambiguous and stored only as a hash", () => {
    const { code, hash } = generateInviteCode()
    expect(code).toMatch(/^SDR-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/)
    expect(hash).toBe(hashInviteCode(code.toLowerCase()))
    expect(hash).not.toContain(code)
  })
})

describe("vendor scoping", () => {
  const actor: Actor = { type: "user", id: "u1", scopes: "*", platformAdmin: false, memberships: { ten_m: "owner", ten_s: "owner" }, vendorScopes: { ten_m: "ven_1" } }
  it("applies only to the marketplace where the seat exists", () => {
    expect(vendorScopeIn(actor, "ten_m")).toBe("ven_1")
    expect(vendorScopeIn(actor, "ten_s")).toBeNull()
  })
  it("never applies to platform admins", () => {
    expect(vendorScopeIn({ ...actor, platformAdmin: true }, "ten_m")).toBeNull()
  })
})

describe("developer sign-in", () => {
  const prev = process.env.FOULAD_DEV_AUTH_SECRET
  afterEach(() => { process.env.FOULAD_DEV_AUTH_SECRET = prev })
  it("is disabled (404) without a long secret", () => {
    process.env.FOULAD_DEV_AUTH_SECRET = "short"
    expect(() => verifyDev("short", "a@b.co")).toThrow(/Not found/)
  })
  it("rejects wrong secrets and normalises email", () => {
    process.env.FOULAD_DEV_AUTH_SECRET = "x".repeat(40)
    expect(() => verifyDev("y".repeat(40), "a@b.co")).toThrow(/Invalid developer secret/)
    expect(verifyDev("x".repeat(40), " A@B.co ").email).toBe("a@b.co")
  })
})
