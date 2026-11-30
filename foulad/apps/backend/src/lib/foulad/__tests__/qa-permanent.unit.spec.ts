import { Modules } from "@medusajs/framework/utils"
import { TENANT_MODULE } from "../../../modules/tenant"
import { ONBOARDING_MODULE } from "../../../modules/onboarding"
import { AGENT_GOVERNANCE_MODULE } from "../../../modules/agent-governance"
import { qaCleanup } from "../onboarding/qa"
import { adminDecide, processExpiries } from "../onboarding/verification"
import { revokeApiClient } from "../api-clients"
import { PERMANENT_QA_BUSINESSES, isPermanentQaBusiness } from "../onboarding/qa-permanent"

/**
 * Designated permanent QA businesses (owner, 2026-11-30): no automated or QA path may suspend or otherwise disable
 * them. Every refusal carries reason permanent_qa_business and is logged.
 */
const SUITE = "qa-sedra-suite-checklist-r1@example.com"
const T = (id: string, handle: string, onboarding: any = {}, extra: any = {}) => ({ id, handle, status: "active", settings: { onboarding, ...extra } })
const TENANTS = [
  T("ten_shop", "qa-shop"),
  T("ten_market", "qa-market", {}, { test_business: true }),
  // The Sedra-App business is a self-service QA business; even a suite identity as creator would not let clean-up touch it.
  T("ten_01M8H7213HZ8F8QN21A9WFA61M", "qa-sedra-app-1", { self_service: true, qa_plan: true, created_by: "u_suite" }),
  T("ten_run", "qa-onb-run", { self_service: true, qa_plan: true, created_by: "u_suite" }),
]

function container() {
  const audits: any[] = []
  const updates: any[] = []
  const clientUpdates: any[] = []
  const services: Record<string, any> = {
    [TENANT_MODULE]: {
      listTenants: async (f: any = {}) => TENANTS.filter((t) => !f.id || ([] as string[]).concat(f.id).includes(t.id)),
      retrieveTenant: async (id: string) => { const t = TENANTS.find((x) => x.id === id); if (!t) throw new Error("not found"); return t },
      updateTenants: async (u: any) => { updates.push(u); return u },
      listApiClients: async (f: any) => [{ id: f.id, status: "active", created_by: f.id === "apic_own" ? "u_qa" : "u_other" }],
      listTenantMembers: async () => [{ tenant_id: "ten_shop", actor_type: "api_client", role: "manager" }],
      updateApiClients: async (u: any) => { clientUpdates.push(u); return u },
    },
    [Modules.USER]: { listUsers: async () => [{ id: "u_suite", email: SUITE }] },
    [ONBOARDING_MODULE]: { listRegistrationInvitations: async () => [] },
    [AGENT_GOVERNANCE_MODULE]: { createAuditLogs: async (a: any) => { audits.push(a); return a } },
    logger: { warn() {}, error() {}, info() {} },
  }
  return { c: { resolve: (k: string) => services[k] }, audits, updates, clientUpdates }
}
const refusals = (audits: any[]) => audits.filter((a) => a.capability === "qa.permanent_business.refused")

describe("permanent QA businesses", () => {
  it("the designated list: qa-shop and qa-market by handle, qa-sedra-app-1 by id; noqat and arab-backup are not in it", () => {
    expect(PERMANENT_QA_BUSINESSES.map((p) => p.handle)).toEqual(["qa-shop", "qa-market", "qa-sedra-app-1"])
    expect(isPermanentQaBusiness({ id: "ten_x", handle: "qa-shop" })).toBe(true)
    expect(isPermanentQaBusiness({ id: "ten_01M8H7213HZ8F8QN21A9WFA61M", handle: "renamed" })).toBe(true)
    // Matched by id where known: another business that takes the handle later is not protected by mistake.
    expect(isPermanentQaBusiness({ id: "ten_other", handle: "qa-sedra-app-1" })).toBe(false)
    expect(isPermanentQaBusiness({ id: "ten_n", handle: "noqat" })).toBe(false)
    expect(isPermanentQaBusiness({ id: "ten_a", handle: "arab-backup" })).toBe(false)
  })

  it("clean-up listing the permanent businesses refuses them (permanent_qa_business, logged); a suite-created business is still suspended", async () => {
    const { c, audits, updates } = container()
    const r = await qaCleanup(c, { id: "u_rv" }, { tenant_ids: ["ten_shop", "ten_market", "ten_01M8H7213HZ8F8QN21A9WFA61M", "ten_run"] })
    expect(r.refused).toEqual([
      { tenant_id: "ten_shop", reason: "permanent_qa_business" },
      { tenant_id: "ten_market", reason: "permanent_qa_business" },
      { tenant_id: "ten_01M8H7213HZ8F8QN21A9WFA61M", reason: "permanent_qa_business" },
    ])
    expect(r.businesses).toEqual([{ tenant_id: "ten_run", handle: "qa-onb-run", status: "suspended" }])
    expect(updates.map((u) => [u.id, u.status])).toEqual([["ten_run", "suspended"]])
    expect(refusals(audits).map((a) => [a.input_redacted.handle, a.input_redacted.action, a.status])).toEqual([
      ["qa-shop", "qa.cleanup", "denied"], ["qa-market", "qa.cleanup", "denied"], ["qa-sedra-app-1", "qa.cleanup", "denied"],
    ])
  })

  it("a QA reviewer's verification suspend, revoke or reject on a permanent business is refused and logged", async () => {
    const { c, audits, updates } = container()
    const reviewer = { type: "user", id: "u_rv", qaReviewer: true, platformAdmin: false } as any
    for (const [tenant, decision] of [["ten_shop", "suspend"], ["ten_01M8H7213HZ8F8QN21A9WFA61M", "suspend"], ["ten_market", "revoke"], ["ten_shop", "reject"]] as const) {
      await expect(adminDecide(c, reviewer, tenant, { decision, reason: "QA" })).rejects.toMatchObject({ code: "forbidden", details: { reason: "permanent_qa_business" } })
    }
    expect(refusals(audits).map((a) => a.input_redacted.action)).toEqual(["verification.suspend", "verification.suspend", "verification.revoke", "verification.reject"])
    expect(updates).toEqual([])
  })

  it("a QA session cannot revoke a permanent business's credentials it did not issue; its own temporary clients it can", async () => {
    const { c, clientUpdates } = container()
    const qa = { type: "user", id: "u_qa", qaSession: true, platformAdmin: false, memberships: { ten_shop: "owner" }, scopes: "*" } as any
    await expect(revokeApiClient(c as any, qa, "apic_operator")).rejects.toMatchObject({ details: { reason: "permanent_qa_business" } })
    expect(clientUpdates).toEqual([])
    expect(await revokeApiClient(c as any, qa, "apic_own")).toEqual({ id: "apic_own", status: "revoked" })
    // An owner signed in normally (not a QA session) is not affected.
    const ownerActor = { ...qa, qaSession: undefined }
    expect(await revokeApiClient(c as any, ownerActor, "apic_operator")).toEqual({ id: "apic_operator", status: "revoked" })
  })

  it("the licence-expiry job never expires a permanent QA business (skipped and logged); other businesses still expire", async () => {
    const { c, audits } = container()
    const past = new Date(Date.now() - 2 * 864e5)
    const rows = [
      { id: "ver_shop", tenant_id: "ten_shop", status: "verified", country_code: "bh", licence_expires_at: past },
      { id: "ver_run", tenant_id: "ten_run", status: "verified", country_code: "bh", licence_expires_at: past },
    ]
    const changed: any[] = []
    // Anything else the job touches (events, notifications) is a no-op recorder.
    const anyModule = new Proxy({}, { get: (_t, k) => async (...a: any[]) => { if (k === "updateBusinessVerifications") changed.push(a[0]); return [] } })
    const base = c.resolve
    const cc = { resolve: (k: string) => {
      if (k === ONBOARDING_MODULE) return new Proxy({}, { get: (_t, m) => m === "listBusinessVerifications" ? async () => rows : m === "listOnboardingSettings" ? async () => [] : (anyModule as any)[m] })
      return base(k) ?? anyModule
    } }
    const out: any = await processExpiries(cc, new Date())
    expect(out.skipped_permanent_qa).toBe(1)
    expect(out.expired).toBe(1)
    expect(changed.some((u) => u.id === "ver_shop")).toBe(false)
    expect(changed.some((u) => u.id === "ver_run" && u.status === "expired")).toBe(true)
    expect(refusals(audits).map((a) => [a.input_redacted.handle, a.input_redacted.action, a.actor_id])).toEqual([["qa-shop", "verification.expire", "system:verification-expiry"]])
  })
})
