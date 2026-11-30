import { evaluatePolicies } from "../business-policy"
import { policyGate } from "../business-policy-gate"
import { BUSINESS_MEMORY_MODULE } from "../../../modules/business-memory"
import { TENANT_MODULE } from "../../../modules/tenant"

/**
 * Business policy enforcement gate (proposal). Unit tests of the gate's decisions; the reviewer's requirements (flag,
 * scoped fail-closed, order after idempotency replay, benchmark, pipeline regression tests) are open TODOs in the PR.
 */
const policy = (o: any = {}) => ({ id: "pol_1", title: "Max discount 15%", rule_type: "max_discount_percent", params: { value: 15 }, enforcement: "block", status: "active", tenant_id: "ten_a", ...o })
function ctx(actorType: "user" | "api_client", policies: any[] | Error) {
  const c = {
    resolve: (k: string) => {
      if (k === BUSINESS_MEMORY_MODULE) return { listBusinessPolicies: async () => { if (policies instanceof Error) throw policies; return policies } }
      if (k === TENANT_MODULE) return { retrieveTenant: async () => ({ default_currency_code: "bhd" }) }
      if (k === "logger") return { warn() {} }
      return undefined
    },
  }
  return { container: c, tenantId: "ten_a", actor: { type: actorType, id: "x" }, vendorId: null, channel: "mcp", requestId: "r" } as any
}
const promo = (value: number) => ({ type: "percentage", value })

describe("business policy gate (proposal)", () => {
  it("ignores capabilities without a policy adapter", async () => {
    expect(await policyGate(ctx("api_client", [policy()]), "orders.cancel", {})).toBeNull()
  })

  it("blocks an assistant on a 'block' violation and only warns a person", async () => {
    const a = await policyGate(ctx("api_client", [policy()]), "promotions.create", promo(30))
    expect(a).toMatchObject({ block: [expect.objectContaining({ policy_id: "pol_1", actual: 30, limit: 15 })], warnings: [] })
    const p = await policyGate(ctx("user", [policy()]), "promotions.create", promo(30))
    expect(p).toMatchObject({ block: null, warnings: [expect.objectContaining({ policy_id: "pol_1" })] })
  })

  it("passes within the policy, and only warns an approved execution", async () => {
    expect(await policyGate(ctx("api_client", [policy()]), "promotions.create", promo(10))).toBeNull()
    expect(await policyGate(ctx("api_client", [policy()]), "promotions.create", promo(30), { approved: true })).toMatchObject({ block: null })
  })

  it("'warn' policies never block", async () => {
    expect(await policyGate(ctx("api_client", [policy({ enforcement: "warn" })]), "promotions.create", promo(30))).toMatchObject({ block: null, warnings: [expect.anything()] })
  })

  it("fails closed for assistants and open for people when the check fails", async () => {
    expect(await policyGate(ctx("api_client", new Error("db down")), "promotions.create", promo(30))).toEqual({ block: [], warnings: [], unavailable: true })
    expect(await policyGate(ctx("user", new Error("db down")), "promotions.create", promo(30))).toBeNull()
  })

  it("evaluates price rules", () => {
    const v = evaluatePolicies([policy({ rule_type: "min_price", params: { value: 2, currency_code: "bhd" } })], { prices: [{ variant_id: "v1", currency_code: "bhd", old_amount: 3, new_amount: 1.5 }] })
    expect(v).toHaveLength(1)
  })
})
