import { describeClient, PERMISSION_CATALOG, SCOPE_INFO, AuthorizeBody } from "../ai-authorization"
import { ALL_SCOPES } from "../authz"

describe("AI authorization (OAuth consent)", () => {
  it("never offers payments:sensitive in any access level", () => {
    for (const a of PERMISSION_CATALOG().access_levels) expect(a.scopes).not.toContain("payments:sensitive")
  })
  it("read-only access has only reading permissions", () => {
    const ro = PERMISSION_CATALOG().access_levels.find((a) => a.key === "read_only")!
    expect(ro.scopes.every((s) => s.endsWith(":read"))).toBe(true)
  })
  it("every scope has an English and Arabic description", () => {
    for (const s of ALL_SCOPES) { expect(SCOPE_INFO[s].en.length).toBeGreaterThan(5); expect(SCOPE_INFO[s].ar.length).toBeGreaterThan(3) }
  })
  it("identifies the assistant platform from the redirect host, not from the self-declared name", () => {
    expect(describeClient({ name: "Claude", redirect_uri: "https://claude.ai/api/mcp/auth_callback" }).verified_platform).toBe("Claude")
    expect(describeClient({ name: "Claude", redirect_uri: "https://evil.example/cb" }).verified_platform).toBeNull()
    expect(describeClient({ name: "Claude", redirect_uri: "https://evil.example/cb" }).redirect_host).toBe("evil.example")
    expect(describeClient({ redirect_uri: "https://chatgpt.com/connector/oauth/x" }).name).toBe("ChatGPT")
  })
  it("rejects unknown access levels and scopes", () => {
    expect(AuthorizeBody.safeParse({ tenant: "qa", access: "owner", client: {} }).success).toBe(false)
    expect(AuthorizeBody.safeParse({ tenant: "qa", access: "assistant", scopes: ["admin:all"], client: {} }).success).toBe(false)
    expect(AuthorizeBody.safeParse({ tenant: "qa", access: "read_only", client: { name: "Claude" } }).success).toBe(true)
  })
})
