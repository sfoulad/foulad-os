import { identityProvider, listIdentityProviders, registerIdentityProvider } from "../identity"

describe("identity provider registry", () => {
  it("lists only enabled, public providers and hides disabled ones", () => {
    let on = false
    registerIdentityProvider({ id: "test-sso", displayName: "Test SSO", public: true, enabled: () => on, verify: async () => ({ provider: "test-sso", subject: "s1", email: "a@b.co", emailVerified: true, privateRelay: false }) })
    registerIdentityProvider({ id: "test-dev", displayName: "Dev", public: false, enabled: () => true, verify: async () => ({ provider: "test-dev", subject: "d", email: null, emailVerified: false, privateRelay: false }) })
    expect(identityProvider("test-sso")).toBeUndefined()
    expect(listIdentityProviders().map((p) => p.id)).not.toContain("test-sso")
    on = true
    expect(identityProvider("test-sso")?.displayName).toBe("Test SSO")
    expect(listIdentityProviders().map((p) => p.id)).toContain("test-sso")
    expect(listIdentityProviders().map((p) => p.id)).not.toContain("test-dev")
  })
  it("rejects invalid provider ids", () => {
    expect(() => registerIdentityProvider({ id: "Bad Id", displayName: "x", public: true, enabled: () => true, verify: async () => ({}) as any })).toThrow()
  })
})
