/**
 * S4 at the point of use: a live gateway payment is never started for a test business, even with live payments
 * enabled; a real business proceeds. Runtime glue is mocked as in payment-runtime.unit.spec.ts; fictional credentials.
 */
const TENANTS: Record<string, any> = { ten_test: { id: "ten_test", handle: "qa-shop", settings: {} }, ten_real: { id: "ten_real", handle: "real-shop", settings: {} } }
let sessionTenant = "ten_test"
let tenantDown = false
const enabledAccount = jest.fn(async (..._a: any[]) => ({ id: "mpa_1", tenant_id: _a[1], provider: "tap", mode: "live" }))

jest.mock("../root-container", () => ({ rootContainer: () => ({ resolve: () => ({
  retrieveTenant: async (id: string) => { if (tenantDown) throw new Error("connection reset"); return TENANTS[id] },
}) }) }))
jest.mock("../gateway-runtime", () => ({
  PUBLIC_API: () => "https://api.sedra.one",
  enabledAccount: (...a: any[]) => enabledAccount(...a),
  credentialsOf: () => ({ secret_key: "sk_live_FICTIONALKEY01" }),
  assertReturnUrl: async (_c: any, _t: any, u: string) => u,
  tenantOfSession: async () => sessionTenant,
  tenantName: async () => "Fictional Shop",
  liveAllowed: () => true,
  recordEvent: async () => undefined,
}))

const { TapProvider } = require("../../../modules/payment-gateways/service")
const start = () => new (TapProvider as any)({}, {}).initiatePayment({ amount: 5, currency_code: "bhd", data: { return_url: "https://shop.sedra.one/done" }, context: { idempotency_key: "payses_S4" } })

describe("live gateway initiatePayment (S4)", () => {
  let fetchMock: jest.Mock
  beforeEach(() => {
    tenantDown = false
    enabledAccount.mockClear()
    fetchMock = jest.fn(async () => ({ status: 200, ok: true, text: async () => JSON.stringify({ id: "chg_1", status: "INITIATED", transaction: { url: "https://checkout.tap.company/x" } }) }))
    ;(global as any).fetch = fetchMock
  })
  it("refuses a test business before any account lookup or provider call", async () => {
    sessionTenant = "ten_test"
    await expect(start()).rejects.toMatchObject({ details: { reason: "test_business_sandbox_only" } })
    expect(enabledAccount).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it("fails closed with a retryable error when the business cannot be read", async () => {
    sessionTenant = "ten_real"
    tenantDown = true
    await expect(start()).rejects.toMatchObject({ status: 503, details: { reason: "tenant_unavailable" } })
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it("a real business proceeds to the provider", async () => {
    sessionTenant = "ten_real"
    const out = await start()
    expect(enabledAccount).toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalled()
    expect(out.data).toMatchObject({ mode: "live", tenant_id: "ten_real" })
  })
})

describe("sandbox gateway initiatePayment (real businesses never take sandbox payments)", () => {
  const { TapSandboxProvider, CredimaxSandboxProvider } = require("../../../modules/payment-gateways/service")
  const startSandbox = (P: any) => new P({}, {}).initiatePayment({ amount: 5, currency_code: "bhd", data: { return_url: "https://shop.sedra.one/done" }, context: { idempotency_key: "payses_SBX" } })
  let fetchMock: jest.Mock
  beforeEach(() => {
    tenantDown = false
    enabledAccount.mockClear()
    fetchMock = jest.fn(async () => ({ status: 200, ok: true, text: async () => JSON.stringify({ id: "chg_1", status: "INITIATED", transaction: { url: "https://sandbox.tap.company/x" } }) }))
    ;(global as any).fetch = fetchMock
  })
  it("refuses a real business before any account lookup or provider call", async () => {
    sessionTenant = "ten_real"
    for (const P of [TapSandboxProvider, CredimaxSandboxProvider]) {
      await expect(startSandbox(P)).rejects.toMatchObject({ status: 403, details: { reason: "sandbox_not_available_for_real_business" } })
    }
    expect(enabledAccount).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it("fails closed when the business cannot be read", async () => {
    sessionTenant = "ten_real"
    tenantDown = true
    await expect(startSandbox(TapSandboxProvider)).rejects.toMatchObject({ status: 503, details: { reason: "tenant_unavailable" } })
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it("a test business proceeds to the provider's sandbox", async () => {
    sessionTenant = "ten_test"
    // Past the business checks (what the mocked live-mode account does next is not this test's concern).
    await startSandbox(TapSandboxProvider).catch(() => undefined)
    expect(enabledAccount).toHaveBeenCalled()
  })
})
