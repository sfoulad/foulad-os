/** customerHasVerifiedContact: which sign-in methods verify a contact for checkout (ADR 0016, decisions 2 and 3). */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { customerHasVerifiedContact, methodVerifiesContact } from "../customer-auth"

const withRows = (rows: any[]) => {
  const calls: any[] = []
  return { calls, c: { resolve: (k: string) => { if (k !== ContainerRegistrationKeys.PG_CONNECTION) throw new Error(k); return { raw: async (_q: string, args: any[]) => (calls.push(args), { rows }) } } } }
}

const env = { ...process.env }
afterEach(() => { process.env = { ...env } })

describe("customerHasVerifiedContact", () => {
  it("password-only account: not proven", async () => {
    const f = withRows([{ provider: "emailpass", entity_id: "a@outlook.com", user_metadata: {} }])
    expect(await customerHasVerifiedContact(f.c, "cus_1")).toBe(false)
    expect(f.calls[0]).toEqual(["cus_1"])
  })
  it("no methods: not proven", async () => {
    expect(await customerHasVerifiedContact(withRows([]).c, "cus_1")).toBe(false)
  })
  it("phone-only account: verified while phone verification is production-ready (decision 2)", async () => {
    const rows = [{ provider: "sedra_phone", entity_id: "fb_1", user_metadata: { email: null } }]
    process.env.FIREBASE_PROJECT_ID = "p"; process.env.SEDRA_PHONE_VERIFICATION = "1"; process.env.SEDRA_PHONE_PRODUCTION = "1"
    const { phoneProviderStatus } = jest.requireActual("../onboarding/phone")
    expect(phoneProviderStatus().production).toBe(true)
    expect(await customerHasVerifiedContact(withRows(rows).c, "cus_1")).toBe(true)
  })
  it("phone-only account: NOT verified while phone is test numbers only", async () => {
    delete process.env.SEDRA_PHONE_PRODUCTION
    expect(await customerHasVerifiedContact(withRows([{ provider: "sedra_phone", entity_id: "fb_1", user_metadata: {} }]).c, "cus_1")).toBe(false)
    expect(methodVerifiesContact({ provider: "sedra_phone" }, false)).toBe(false)
    expect(methodVerifiesContact({ provider: "sedra_phone" }, true)).toBe(true)
    expect(methodVerifiesContact({ provider: "emailpass", entity_id: "a@x.com", user_metadata: {} }, true)).toBe(false)
  })
  it("an email-code method proves it, also next to a password method", async () => {
    expect(await customerHasVerifiedContact(withRows([{ provider: "emailpass", entity_id: "a@x.com", user_metadata: {} }, { provider: "sedra_email", entity_id: "a@x.com", user_metadata: { email: "a@x.com", email_authoritative: true } }]).c, "cus_1")).toBe(true)
  })
  it("Google: only an authoritative email (Gmail, or Workspace with hd) proves it", async () => {
    expect(await customerHasVerifiedContact(withRows([{ provider: "sedra_google", entity_id: "g1", user_metadata: { email: "a@gmail.com", email_verified: true, email_authoritative: true } }]).c, "cus_1")).toBe(true)
    expect(await customerHasVerifiedContact(withRows([{ provider: "sedra_google", entity_id: "g1", user_metadata: { email: "a@outlook.com", email_verified: true, email_authoritative: false } }]).c, "cus_1")).toBe(false)
  })
  it("Apple relay or Apple-owned domain proves it; another domain does not", async () => {
    expect(await customerHasVerifiedContact(withRows([{ provider: "sedra_apple", entity_id: "a1", user_metadata: { email: "x@privaterelay.appleid.com", email_verified: true, email_authoritative: true } }]).c, "cus_1")).toBe(true)
    expect(await customerHasVerifiedContact(withRows([{ provider: "sedra_apple", entity_id: "a1", user_metadata: { email: "x@company.com", email_verified: true, email_authoritative: false } }]).c, "cus_1")).toBe(false)
  })
  it("a separate account created for a proven address (placeholder email) qualifies through its method", async () => {
    expect(await customerHasVerifiedContact(withRows([{ provider: "sedra_email", entity_id: "a@x.com", user_metadata: { email: "a@x.com", email_authoritative: true } }]).c, "cus_new")).toBe(true)
  })
})
