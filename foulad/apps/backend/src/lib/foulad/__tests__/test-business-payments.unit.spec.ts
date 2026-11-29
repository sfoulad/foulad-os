jest.mock("../root-container", () => ({ rootContainer: () => ({ resolve: () => ({ listPayments: async () => [] }) }) }))
import { TENANT_MODULE } from "../../../modules/tenant"
import { MERCHANT_PAYMENTS_MODULE } from "../../../modules/merchant-payments"
import { assertNotTestLive, assertPaymentProviderAllowed, storefrontProviders } from "../merchant-payments"

/** S4: test businesses are sandbox-only (account creation, storefront offer and payment sessions); real businesses are unaffected. */
const TENANTS: Record<string, any> = {
  t_test: { id: "t_test", handle: "qa-shop", settings: {} },
  t_flag: { id: "t_flag", handle: "shop-x", settings: { test_business: true } },
  t_real: { id: "t_real", handle: "real-shop", settings: {} },
}
function container(accounts: any[] = [], opts: { tenantError?: boolean } = {}) {
  const services: Record<string, any> = {
    [TENANT_MODULE]: { retrieveTenant: async (id: string) => { if (opts.tenantError || !TENANTS[id]) throw new Error("db unavailable"); return TENANTS[id] } },
    [MERCHANT_PAYMENTS_MODULE]: { listMerchantPaymentAccounts: async (f: any) => accounts.filter((a) => a.tenant_id === f.tenant_id && a.status === f.status) },
  }
  return { resolve: (k: string) => services[k] }
}
const reason = async (p: Promise<unknown>) => p.then(() => null, (e: any) => e.details?.reason ?? e.message)

describe("assertNotTestLive", () => {
  it("sandbox is always allowed", async () => {
    expect(await reason(assertNotTestLive(container([], { tenantError: true }), "t_test", "sandbox"))).toBeNull()
  })
  it("refuses live for test businesses (qa- handle or test_business flag)", async () => {
    expect(await reason(assertNotTestLive(container(), "t_test", "live"))).toBe("test_business_sandbox_only")
    expect(await reason(assertNotTestLive(container(), "t_flag", "live"))).toBe("test_business_sandbox_only")
  })
  it("fails closed when the business cannot be read", async () => {
    expect(await reason(assertNotTestLive(container([], { tenantError: true }), "t_real", "live"))).toBe("test_business_sandbox_only")
    expect(await reason(assertNotTestLive(container(), "t_missing", "live"))).toBe("test_business_sandbox_only")
  })
  it("real businesses pass this check (the general live gate still applies elsewhere)", async () => {
    expect(await reason(assertNotTestLive(container(), "t_real", "live"))).toBeNull()
  })
})

describe("storefrontProviders", () => {
  const acc = (tenant_id: string, provider: string, mode: string) => ({ id: `${tenant_id}_${provider}_${mode}`, tenant_id, provider, mode, status: "enabled" })
  const accounts = [acc("t_test", "tap", "sandbox"), acc("t_test", "tap", "live"), acc("t_real", "tap", "sandbox"), acc("t_real", "tap", "live")]
  it("a test business offers sandbox accounts only", async () => {
    expect((await storefrontProviders(container(accounts), "t_test")).map((p) => p.id)).toEqual(["pp_sedra_sandbox", "pp_tap-sandbox_sedra"])
  })
  it("a real business keeps all its enabled accounts", async () => {
    expect((await storefrontProviders(container(accounts), "t_real")).map((p) => p.id)).toEqual(["pp_sedra_sandbox", "pp_tap-sandbox_sedra", "pp_tap_sedra"])
  })
  it("fails closed (sandbox only) when the business cannot be read", async () => {
    expect((await storefrontProviders(container(accounts, { tenantError: true }), "t_real")).map((p) => p.id)).toEqual(["pp_sedra_sandbox", "pp_tap-sandbox_sedra"])
  })
})

describe("payment sessions (assertPaymentProviderAllowed)", () => {
  it("test businesses may use sandbox and offline providers only", async () => {
    const c = container()
    for (const pid of ["pp_sedra_sandbox", "pp_tap-sandbox_sedra", "pp_offline_sedra", "pp_system_default"]) expect(await reason(assertPaymentProviderAllowed(c, ["t_test"], pid))).toBeNull()
    for (const pid of ["pp_tap_sedra", "pp_credimax_sedra", "pp_unknown"]) expect(await reason(assertPaymentProviderAllowed(c, ["t_test"], pid))).toBe("test_business_sandbox_only")
  })
  it("a marketplace cart with any test merchant is refused a live gateway; real-only carts are not", async () => {
    const c = container()
    expect(await reason(assertPaymentProviderAllowed(c, ["t_real", "t_flag"], "pp_tap_sedra"))).toBe("test_business_sandbox_only")
    expect(await reason(assertPaymentProviderAllowed(c, ["t_real"], "pp_tap_sedra"))).toBeNull()
    expect(await reason(assertPaymentProviderAllowed(c, [], "pp_tap_sedra"))).toBeNull()
  })
})
