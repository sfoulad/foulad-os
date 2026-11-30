/**
 * Owner item 6 (ADR 0018): SMS ownership alone never exposes an earlier owner's data. Unit tests of the reusable gate
 * requireSecondFactorFor (built on the shared step-up gate requireStrongRecentSignIn, #77's API), the token claims
 * (sedra_amr, auth_time, sf_since) and the refresh override that keeps them.
 */
import jwt from "jsonwebtoken"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { assertVisible, filterVisible, phoneSessionView, requireSecondFactorFor } from "../shopper-phone/step-up"
import { requireStrongRecentSignIn } from "../step-up"
import { mintCustomerToken } from "../customer-auth"
import { customerTokenRefresh } from "../customer-token-refresh"

const SECRET = "unit-test-jwt-secret"
const now = () => Math.floor(Date.now() / 1000)
const DAY = 86_400

/** A container with one customer (created `ageDays` ago) and its sign-in methods. */
function scope(ageDays: number, providers: { provider: string; created_days_ago?: number }[] = [{ provider: "sedra_phone" }]) {
  const created = new Date((now() - ageDays * DAY) * 1000)
  const ais = providers.map((p, i) => ({ id: `ai_${i}`, app_metadata: { customer_id: "cus_1" }, provider_identities: [{ id: `pi_${i}`, provider: p.provider, created_at: new Date((now() - (p.created_days_ago ?? ageDays) * DAY) * 1000) }] }))
  return {
    resolve: (k: string) => {
      if (k === Modules.CUSTOMER) return { retrieveCustomer: async () => ({ id: "cus_1", created_at: created }) }
      if (k === Modules.AUTH) return { listAuthIdentities: async () => ais, retrieveAuthIdentity: async (id: string) => ais.find((a) => a.id === id) ?? ais[0] }
      if (k === ContainerRegistrationKeys.CONFIG_MODULE) return { projectConfig: { http: { jwtSecret: SECRET, jwtExpiresIn: "1h" } } }
      throw new Error(`no ${k}`)
    },
  }
}
const tokenFor = (claims: Record<string, unknown>) => jwt.sign({ actor_id: "cus_1", actor_type: "customer", auth_identity_id: "ai_0", ...claims }, SECRET)
const req = (s: any, claims: Record<string, unknown>) => ({ scope: s, headers: { authorization: `Bearer ${tokenFor(claims)}` }, auth_context: { actor_type: "customer", actor_id: "cus_1", auth_identity_id: "ai_0" } })

describe("phone session window", () => {
  it("a phone session sees only what was created since its sign-in", async () => {
    const r = req(scope(400), { sedra_amr: "phone", auth_provider: "sedra_phone", auth_time: now() - 60 })
    const since = await requireSecondFactorFor(r, "cus_1", "history")
    expect(since).toBe(now() - 60)
    const rows = [{ id: "old", created_at: new Date((now() - 30 * DAY) * 1000) }, { id: "new", created_at: new Date() }]
    expect(filterVisible(rows, since).map((x) => x.id)).toEqual(["new"])
    expect(() => assertVisible(rows[0].created_at, since)).toThrow(expect.objectContaining({ details: expect.objectContaining({ reason: "step_up_required" }) }))
  })
  it("an account created in this phone session sees everything it has", async () => {
    const r = req(scope(0), { sedra_amr: "phone", auth_time: now() - 5 })
    expect(await requireSecondFactorFor(r, "cus_1", "history")).toBeNull()
  })
  it("a session without a readable sign-in time sees only what is created from now on", async () => {
    const v = await phoneSessionView(req(scope(400), { sedra_amr: "phone" }), "cus_1")
    expect(v.since).toBeGreaterThanOrEqual(now() - 1)
  })
  it("email, Google and Apple sessions are not limited", async () => {
    for (const amr of ["email_code", "google", "apple"]) {
      expect(await requireSecondFactorFor(req(scope(400), { sedra_amr: amr, auth_time: now() }), "cus_1", "history")).toBeNull()
      await expect(requireSecondFactorFor(req(scope(400), { sedra_amr: amr, auth_time: now() }), "cus_1", "change")).resolves.toBeNull()
    }
  })
  it("a cookie session made with the phone method is a phone session too", async () => {
    const s = scope(400)
    const v = await phoneSessionView({ scope: s, headers: {}, auth_context: { actor_type: "customer", actor_id: "cus_1", auth_identity_id: "ai_0" } }, "cus_1")
    expect(v.phone).toBe(true)
  })
})

describe("changes, deletion and export need a step-up", () => {
  it("a phone session gets 403 step_up_required with the methods that can step it up", async () => {
    const r = req(scope(400, [{ provider: "sedra_phone" }, { provider: "sedra_email" }]), { sedra_amr: "phone", auth_time: now() })
    for (const p of ["change", "delete", "export"] as const) {
      await expect(requireSecondFactorFor(r, "cus_1", p)).rejects.toMatchObject({ status: 403, details: { reason: "step_up_required", methods: ["email_code"] } })
    }
    await expect(requireStrongRecentSignIn({ ...r, customerId: "cus_1" })).rejects.toMatchObject({ details: { reason: "step_up_required" } })
  })
  it("a phone-only account is offered to add a method or to use support", async () => {
    await expect(requireSecondFactorFor(req(scope(400), { sedra_amr: "phone", auth_time: now() }), "cus_1", "change")).rejects.toMatchObject({ details: { methods: ["email_code", "google", "apple", "support"] } })
  })
  it("after a step-up: changes allowed; history from when the proven method was linked; deletion only if that covers the account", async () => {
    const linked = now() - 100 * DAY
    const s = scope(400, [{ provider: "sedra_phone" }, { provider: "sedra_email", created_days_ago: 100 }])
    const r = req(s, { sedra_amr: "email_code", auth_time: now(), sf_since: linked })
    await expect(requireSecondFactorFor(r, "cus_1", "change")).resolves.toBe(linked)
    expect(await requireSecondFactorFor(r, "cus_1", "history")).toBe(linked)
    await expect(requireSecondFactorFor(r, "cus_1", "delete")).rejects.toMatchObject({ details: { reason: "step_up_required", methods: ["support"] } })
    // A method linked when the account was created covers everything.
    const all = req(scope(400, [{ provider: "sedra_phone" }, { provider: "sedra_email" }]), { sedra_amr: "email_code", auth_time: now(), sf_since: now() - 400 * DAY })
    await expect(requireSecondFactorFor(all, "cus_1", "delete")).resolves.toBeNull()
  })
})

describe("token claims and refresh", () => {
  const c = scope(400)
  it("phone tokens carry sedra_amr phone and auth_time; other providers their own amr", () => {
    const t: any = jwt.decode(mintCustomerToken(c, "cus_1", "ai_0", "sedra_phone").token)
    expect(t).toMatchObject({ sedra_amr: "phone", auth_provider: "sedra_phone" })
    expect(Math.abs(t.auth_time - now())).toBeLessThanOrEqual(1)
    expect((jwt.decode(mintCustomerToken(c, "cus_1", "ai_0", "sedra_email").token) as any).sedra_amr).toBe("email_code")
    expect((jwt.decode(mintCustomerToken(c, "cus_1", "ai_0", "sedra_google").token) as any).sedra_amr).toBe("google")
  })
  it("refresh keeps auth_time, sedra_amr and sf_since (a window cannot be renewed by refreshing)", async () => {
    const authTime = now() - 3600, sf = now() - 50 * DAY
    const old = jwt.sign({ actor_id: "cus_1", actor_type: "customer", auth_identity_id: "ai_0", auth_provider: "sedra_phone", sedra_amr: "email_code", auth_time: authTime, sf_since: sf }, SECRET)
    const res: any = { json: jest.fn(), status: jest.fn(() => res) }
    const next = jest.fn()
    await customerTokenRefresh({ scope: c, headers: { authorization: `Bearer ${old}` } } as any, res, next)
    expect(next).not.toHaveBeenCalled()
    const t: any = jwt.decode(res.json.mock.calls[0][0].token)
    expect(t).toMatchObject({ auth_time: authTime, sedra_amr: "email_code", sf_since: sf, actor_id: "cus_1" })
  })
  it("refresh leaves other tokens to Medusa and refuses a removed sign-in method", async () => {
    const next = jest.fn(), res: any = { json: jest.fn(), status: jest.fn(() => res) }
    await customerTokenRefresh({ scope: c, headers: { authorization: `Bearer ${jwt.sign({ actor_type: "user", actor_id: "u" }, SECRET)}` } } as any, res, next)
    expect(next).toHaveBeenCalled()
    const other = jwt.sign({ actor_id: "cus_2", actor_type: "customer", auth_identity_id: "ai_0", auth_time: now() }, SECRET)
    await customerTokenRefresh({ scope: c, headers: { authorization: `Bearer ${other}` } } as any, res, jest.fn())
    expect(res.status).toHaveBeenCalledWith(401)
  })
})
