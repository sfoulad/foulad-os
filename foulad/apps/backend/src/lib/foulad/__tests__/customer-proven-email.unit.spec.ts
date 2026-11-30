/** customerHasProvenEmail: which sign-in methods prove an email for checkout (ADR 0016, decision 4). */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { customerHasProvenEmail } from "../customer-auth"

const withRows = (rows: any[]) => {
  const calls: any[] = []
  return { calls, c: { resolve: (k: string) => { if (k !== ContainerRegistrationKeys.PG_CONNECTION) throw new Error(k); return { raw: async (_q: string, args: any[]) => (calls.push(args), { rows }) } } } }
}

describe("customerHasProvenEmail", () => {
  it("password-only account: not proven", async () => {
    const f = withRows([{ provider: "emailpass", entity_id: "a@outlook.com", user_metadata: {} }])
    expect(await customerHasProvenEmail(f.c, "cus_1")).toBe(false)
    expect(f.calls[0]).toEqual(["cus_1"])
  })
  it("no methods: not proven", async () => {
    expect(await customerHasProvenEmail(withRows([]).c, "cus_1")).toBe(false)
  })
  it("phone-only account: not proven (no email)", async () => {
    expect(await customerHasProvenEmail(withRows([{ provider: "sedra_phone", entity_id: "fb_1", user_metadata: { email: null } }]).c, "cus_1")).toBe(false)
  })
  it("an email-code method proves it, also next to a password method", async () => {
    expect(await customerHasProvenEmail(withRows([{ provider: "emailpass", entity_id: "a@x.com", user_metadata: {} }, { provider: "sedra_email", entity_id: "a@x.com", user_metadata: { email: "a@x.com", email_authoritative: true } }]).c, "cus_1")).toBe(true)
  })
  it("Google: only an authoritative email (Gmail, or Workspace with hd) proves it", async () => {
    expect(await customerHasProvenEmail(withRows([{ provider: "sedra_google", entity_id: "g1", user_metadata: { email: "a@gmail.com", email_verified: true, email_authoritative: true } }]).c, "cus_1")).toBe(true)
    expect(await customerHasProvenEmail(withRows([{ provider: "sedra_google", entity_id: "g1", user_metadata: { email: "a@outlook.com", email_verified: true, email_authoritative: false } }]).c, "cus_1")).toBe(false)
  })
  it("Apple relay or Apple-owned domain proves it; another domain does not", async () => {
    expect(await customerHasProvenEmail(withRows([{ provider: "sedra_apple", entity_id: "a1", user_metadata: { email: "x@privaterelay.appleid.com", email_verified: true, email_authoritative: true } }]).c, "cus_1")).toBe(true)
    expect(await customerHasProvenEmail(withRows([{ provider: "sedra_apple", entity_id: "a1", user_metadata: { email: "x@company.com", email_verified: true, email_authoritative: false } }]).c, "cus_1")).toBe(false)
  })
  it("a separate account created for a proven address (placeholder email) qualifies through its method", async () => {
    expect(await customerHasProvenEmail(withRows([{ provider: "sedra_email", entity_id: "a@x.com", user_metadata: { email: "a@x.com", email_authoritative: true } }]).c, "cus_new")).toBe(true)
  })
})
