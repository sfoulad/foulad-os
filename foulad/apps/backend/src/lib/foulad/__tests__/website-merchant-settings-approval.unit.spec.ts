import { merchantSettingKeys, needsMerchantApproval } from "../capabilities/website"
import { getCapability } from "../capabilities"

/** MCP with Edit access: brand, contact, social, navigation and footer changes by an assistant are approvals. */
describe("website.update_draft merchant settings from an assistant", () => {
  const ai = { type: "api_client" }
  const person = { type: "user" }
  it("content keys are not merchant settings", () => {
    expect(merchantSettingKeys({ announcement: {}, seo: {}, home: {}, pages: [] })).toEqual([])
    expect(needsMerchantApproval(ai, { home: {} })).toBe(false)
  })
  it("brand, contact, social, navigation and footer from an assistant need approval", () => {
    for (const k of ["branding", "contact", "social", "navigation", "footer"]) expect(needsMerchantApproval(ai, { [k]: {} })).toBe(true)
    expect(merchantSettingKeys({ branding: {}, home: {}, contact: {} })).toEqual(["branding", "contact"])
  })
  it("people edit their own settings directly", () => {
    expect(needsMerchantApproval(person, { branding: {}, contact: {} })).toBe(false)
  })
  it("the capability is gated for API clients only, never fully sensitive", async () => {
    const cap: any = getCapability("website.update_draft")
    expect(cap.action).toBe("write")
    expect(cap.apiClientApproval).toBeDefined()
    expect(await cap.apiClientApproval.when({ actor: ai }, { patch: { contact: {} } })).toBe(true)
    expect(await cap.apiClientApproval.when({ actor: ai }, { patch: { pages: [] } })).toBe(false)
    expect(await cap.apiClientApproval.when({ actor: person }, { patch: { contact: {} } })).toBe(false)
  })
})
