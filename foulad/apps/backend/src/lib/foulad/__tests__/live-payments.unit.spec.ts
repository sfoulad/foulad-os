import { TENANT_MODULE } from "../../../modules/tenant"
import { MERCHANT_PAYMENTS_MODULE } from "../../../modules/merchant-payments"
import { AGENT_GOVERNANCE_MODULE } from "../../../modules/agent-governance"
import { assertLiveAmountWithinCap, assertLiveModeAllowed, auditLiveSession, liveBusinessAllowed, liveCapMinor } from "../live-payments"
import { createAccount } from "../merchant-payments"

/** D18 controlled live payments: allowlist, per-transaction cap (fail closed), sandbox and test businesses. */
const TENANTS: Record<string, any> = {
  t_store: { id: "t_store", handle: "foulad-store", settings: {} },
  t_other: { id: "t_other", handle: "other-shop", settings: {} },
  t_test: { id: "t_test", handle: "qa-shop", settings: {} },
}
const audits: any[] = []
const container = () => {
  const services: Record<string, any> = {
    [TENANT_MODULE]: { retrieveTenant: async (id: string) => TENANTS[id] },
    [AGENT_GOVERNANCE_MODULE]: { createAuditLogs: async (r: any) => { audits.push(r) } },
    [MERCHANT_PAYMENTS_MODULE]: { listMerchantPaymentAccounts: async () => [] },
  }
  return { resolve: (k: string) => services[k] }
}
const reason = (p: Promise<unknown> | (() => unknown)) =>
  (typeof p === "function" ? Promise.resolve().then(p) : p).then(() => null, (e: any) => e.details?.reason ?? e.message)
const ENV = ["SEDRA_LIVE_PAYMENTS_ENABLED", "SEDRA_LIVE_PAYMENTS_BUSINESSES", "SEDRA_LIVE_PAYMENT_MAX"]
const saved: Record<string, string | undefined> = {}
beforeEach(() => { audits.length = 0; for (const k of ENV) { saved[k] = process.env[k]; delete process.env[k] } })
afterEach(() => { for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] } })
const on = (businesses = "foulad-store", max?: string) => {
  process.env.SEDRA_LIVE_PAYMENTS_ENABLED = "1"
  process.env.SEDRA_LIVE_PAYMENTS_BUSINESSES = businesses
  if (max !== undefined) process.env.SEDRA_LIVE_PAYMENT_MAX = max
}

describe("live allowlist", () => {
  it("is off by default: nothing is allowed", () => {
    expect(liveBusinessAllowed(TENANTS.t_store)).toBe(false)
  })
  it("the switch alone, with an empty or missing list, allows no business", () => {
    process.env.SEDRA_LIVE_PAYMENTS_ENABLED = "1"
    expect(liveBusinessAllowed(TENANTS.t_store)).toBe(false)
    process.env.SEDRA_LIVE_PAYMENTS_BUSINESSES = " , "
    expect(liveBusinessAllowed(TENANTS.t_store)).toBe(false)
  })
  it("the list alone, without the switch, allows nothing", () => {
    process.env.SEDRA_LIVE_PAYMENTS_BUSINESSES = "foulad-store"
    expect(liveBusinessAllowed(TENANTS.t_store)).toBe(false)
  })
  it("allows a listed handle or id (case and spaces ignored) and no one else", () => {
    on(" Foulad-Store , t_x")
    expect(liveBusinessAllowed(TENANTS.t_store)).toBe(true)
    expect(liveBusinessAllowed({ id: "t_x", handle: "z" })).toBe(true)
    expect(liveBusinessAllowed(TENANTS.t_other)).toBe(false)
  })
  it("assertLiveModeAllowed: sandbox always passes; live passes for the listed business only, with the existing reason otherwise", async () => {
    expect(await reason(assertLiveModeAllowed(container(), "t_other", "sandbox"))).toBeNull()
    expect(await reason(assertLiveModeAllowed(container(), "t_store", "live"))).toBe("live_payments_not_authorized")
    on()
    expect(await reason(assertLiveModeAllowed(container(), "t_store", "live"))).toBeNull()
    expect(await reason(assertLiveModeAllowed(container(), "t_other", "live"))).toBe("live_payments_not_authorized")
  })
  it("a test business is never live, even when listed", async () => {
    on("qa-shop,foulad-store")
    expect(await reason(assertLiveModeAllowed(container(), "t_test", "live"))).toBe("test_business_sandbox_only")
    expect(liveBusinessAllowed(TENANTS.t_test)).toBe(true) // the list alone is not enough; the test-business check runs first
  })
  it("createAccount keeps refusing live unless allowlisted; sandbox is not gated", async () => {
    const body = { provider: "tap", mode: "live" as const, config: {} }
    expect(await reason(createAccount(container(), "t_store", "u", body))).toBe("live_payments_not_authorized")
    on("other-shop")
    expect(await reason(createAccount(container(), "t_store", "u", body))).toBe("live_payments_not_authorized")
    expect(await reason(createAccount(container(), "t_test", "u", { ...body, provider: "tap" }))).toBe("test_business_sandbox_only")
  })
})

describe("live amount cap", () => {
  it("fails closed when the cap is unset, empty, zero or malformed", async () => {
    for (const v of [undefined, "", "0", "0.000", "-1", "abc", "1,000", "1e3"]) {
      expect(await reason(() => assertLiveAmountWithinCap(0.1, "bhd", { SEDRA_LIVE_PAYMENT_MAX: v }))).toBe("live_cap_not_configured")
    }
  })
  it("BHD 3-decimal amounts: 0.100 and exactly 1.000 pass; 1.001 and 1.0005 are over the cap of 1.000", async () => {
    const env = { SEDRA_LIVE_PAYMENT_MAX: "1.000" }
    expect(assertLiveAmountWithinCap(0.1, "bhd", env)).toBe("1.000")
    expect(assertLiveAmountWithinCap(1, "bhd", env)).toBe("1.000")
    expect(assertLiveAmountWithinCap(0.999, "BHD", env)).toBe("1.000")
    expect(await reason(() => assertLiveAmountWithinCap(1.001, "bhd", env))).toBe("live_amount_over_cap")
    expect(await reason(() => assertLiveAmountWithinCap(1.0005, "bhd", env))).toBe("live_amount_over_cap")
  })
  it("is currency aware: the cap is in the order currency's major units", async () => {
    expect(liveCapMinor("bhd", "1.000")).toBe(1000n)
    expect(liveCapMinor("usd", "1.000")).toBe(100n) // 2 decimals
    expect(liveCapMinor("jpy", "500")).toBe(500n) // 0 decimals
    expect(assertLiveAmountWithinCap(1, "usd", { SEDRA_LIVE_PAYMENT_MAX: "1.00" })).toBe("1.00")
    expect(await reason(() => assertLiveAmountWithinCap(1.01, "usd", { SEDRA_LIVE_PAYMENT_MAX: "1.00" }))).toBe("live_amount_over_cap")
    expect(await reason(() => assertLiveAmountWithinCap(501, "jpy", { SEDRA_LIVE_PAYMENT_MAX: "500" }))).toBe("live_amount_over_cap")
  })
  it("a non-finite amount is refused", async () => {
    expect(await reason(() => assertLiveAmountWithinCap(NaN, "bhd", { SEDRA_LIVE_PAYMENT_MAX: "1.000" }))).toBe("live_amount_over_cap")
  })
})

describe("live session audit", () => {
  it("writes business, amount, currency, gateway and cap", async () => {
    await auditLiveSession(container(), "t_store", { gateway: "tap", amount: 0.1, currency: "BHD", cap: "1.000", session_id: "payses_1" })
    expect(audits).toHaveLength(1)
    expect(audits[0]).toMatchObject({ tenant_id: "t_store", capability: "payments.live_session.create", action_class: "sensitive" })
    expect(audits[0].input_redacted).toEqual({ tenant_id: "t_store", gateway: "tap", amount: 0.1, currency_code: "bhd", cap: "1.000", session_id: "payses_1" })
  })
})
