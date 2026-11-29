import { normalizePhone, FICTIONAL_TEST_NUMBER } from "../onboarding/phone"
import { evaluate } from "../onboarding/verification"
import { POLICY_DEFAULTS, CountryConfig } from "../onboarding/policy"

const BH = POLICY_DEFAULTS.countries[0]
const tenant = (activities: string[], extra: any = {}) => ({ id: "ten_1", handle: "biz", settings: { onboarding: { activities }, ...extra } })
const found = (rec: any, mode = "authorized_api") => ({ outcome: "found", records: [rec], source: { provider: "x", name: "Registry", mode } })
const REC = { registration_number: "1234", branch_number: "1", name_en: "A", name_ar: null, status: "active", status_label: "Active", registered_at: "2020-01-01", expires_at: "2099-01-01", legal_entity_type: "WLL", activities: [{ code: "4719", name: "Retail sale" }], address: null, official_reference: "R", listed_people: [{ name: "O", role: "owner", phone_e164: "+97336000000" }] }

describe("phone normalization", () => {
  it("normalizes Bahrain mobiles to E.164 and rejects landlines and junk", () => {
    expect(normalizePhone("3612 3456", "BH")).toEqual({ e164: "+97336123456", country: "BH" })
    expect(normalizePhone("+973 3612 3456").e164).toBe("+97336123456")
    expect(() => normalizePhone("1712 3456", "BH")).toThrow()
    expect(() => normalizePhone("12")).toThrow()
  })
  it("fictional test numbers are recognised only in the 555-01XX range", () => {
    expect(FICTIONAL_TEST_NUMBER.test("+12025550142")).toBe(true)
    expect(FICTIONAL_TEST_NUMBER.test("+12025551234")).toBe(false)
    expect(FICTIONAL_TEST_NUMBER.test("+97336123456")).toBe(false)
  })
})

describe("verification evaluation", () => {
  const base = { licence_type: "cr", registration_number: "1234", branch_number: "1", status: "in_progress", authority: { role: "owner_or_partner", declaration_accepted_at: "2026-11-29" } }
  const ctx = (v: any, docs: any[] = [], t = tenant(["retail_goods"])) => ({ policy: POLICY_DEFAULTS as any, country: BH, v: { ...base, ...v }, docs, tenant: t })

  it("auto-approves only when the registry is authoritative and lists the applicant's verified mobile", () => {
    const ok = evaluate(ctx({ registry: found(REC) }), "+97336000000")
    expect(ok.auto_approvable).toBe(true)
    expect(ok.requirements).toEqual([])
    const other = evaluate(ctx({ registry: found(REC) }), "+97336999999")
    expect(other.auto_approvable).toBe(false)
    expect(other.checks.authority.state).toBe("manual")
    expect(other.missing_documents).toEqual(["owner_identity"])
  })

  it("manual registry access (Sijilat today) always needs the certificate and never auto-approves", () => {
    const r = evaluate(ctx({ registry: { outcome: "manual_only", records: [], source: { mode: "manual" } } }), "+97336000000")
    expect(r.auto_approvable).toBe(false)
    expect(r.missing_documents).toEqual(expect.arrayContaining(["cr_certificate", "owner_identity"]))
  })

  it("expired or inactive registrations block submission", () => {
    const r = evaluate(ctx({ registry: found({ ...REC, status: "expired" }) }), null)
    expect(r.blocking_checks).toContain("registration_active")
  })

  it("documents depend on role and activity, and reviewer requests are added", () => {
    const sig = evaluate(ctx({ registry: found(REC), authority: { role: "authorized_signatory", declaration_accepted_at: "x" } }, [], tenant(["food_beverage"])), null)
    expect(sig.missing_documents).toEqual(expect.arrayContaining(["signatory_identity", "authorization_letter", "food_licence"]))
    const req = evaluate(ctx({ registry: found(REC), status: "info_required", info_request: { documents: ["licence_certificate"] } }), "+97336000000")
    expect(req.missing_documents).toContain("licence_certificate")
  })

  it("test registration numbers never verify a real business", () => {
    const r = evaluate(ctx({ registration_number: "9900001", registry: found(REC) }), "+97336000000")
    expect(r.blocking_checks).toContain("licence_details")
  })

  it("a registry record without activities or people never breaks evaluation", () => {
    const bare = { ...REC, activities: undefined, listed_people: undefined } as any
    const r = evaluate(ctx({ registry: found(bare) }), null)
    expect(r.checks.activities_licensed.state).toBe("manual")
  })

  it("declaration is required", () => {
    const r = evaluate(ctx({ registry: found(REC), authority: null }), "+97336000000")
    expect(r.blocking_checks).toContain("declaration")
  })
})

describe("country configuration", () => {
  it("Bahrain defaults support CR, Sijili and other licences with no grace period by default", () => {
    expect(BH.licence_types.map((l) => l.key)).toEqual(["cr", "sijili", "other_licence"])
    expect(BH.expiry_grace_days).toBe(0)
    expect(CountryConfig.safeParse({ ...BH, code: "sa", currency_code: "sar", timezone: "Asia/Riyadh", phone_country: "SA" }).success).toBe(true)
  })
})
