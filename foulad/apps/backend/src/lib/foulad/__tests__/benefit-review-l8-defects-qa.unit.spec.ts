/**
 * QA review L8 (CORE-022) of feat/benefit-server-verification: defect demonstrations (expected to FAIL until
 * fixed). Fake fetch only; no BENEFIT or payment host is contacted. Fictional credentials.
 */
const CREDS = { tranportal_id: "qal8tranportal", tranportal_password: "L8-fict!pw", resource_key: "D".repeat(32), protocol: "" }
const ACCOUNT = { id: "mpa_l8", tenant_id: "ten_l8", provider: "benefit", mode: "sandbox" }
let creds: any = CREDS

jest.mock("../root-container", () => ({ rootContainer: () => ({ resolve: () => ({ listPayments: async () => [] }) }) }))
jest.mock("../gateway-runtime", () => ({
  PUBLIC_API: () => "https://api.sedra.one",
  accountById: async () => ACCOUNT,
  enabledAccount: async () => ACCOUNT,
  credentialsOf: () => creds,
  assertReturnUrl: async (_c: any, _t: any, u: string) => u,
  tenantOfSession: async () => "ten_l8",
  tenantName: async () => "Fictional Shop",
  liveAllowed: () => false,
  lastReturn: async () => undefined,
  sessionOf: async () => null,
  sessionEvents: async () => [],
  recordEvent: async () => {},
  recordEventOnce: async () => true,
}))
jest.mock("../sandbox-only", () => ({ assertNotTestLive: async () => {}, businessKind: async () => "real" }), { virtual: true })

let calls: string[] = []
let reply = ""
beforeEach(() => {
  calls = []
  creds = CREDS
  reply = "<error_code_tag>IPAY0100263</error_code_tag><error_text>not found</error_text>"
  ;(global as any).fetch = async (url: string) => { calls.push(url); return { status: 200, ok: true, headers: new Headers(), text: async () => reply, json: async () => JSON.parse(reply) } as any }
})

describe("L8-F1 (critical): shopper-supplied payment session data can mark an unpaid session as captured", () => {
  // Medusa's payment module stores { ...input.data, ...providerOutput.data } (packages/modules/payment/src/services/
  // payment-module.ts createPaymentSession), and POST /store/payment-collections/:id/payment-sessions accepts any
  // `data` object. Sedra's initiatePayment output does not set gateway_status, so the shopper's value survives, and
  // status() treats data.gateway_status in PAID as "a confirmed capture is final".
  it("an unpaid BENEFIT sandbox session with injected gateway_status=captured must not authorize as captured", async () => {
    const { BenefitSandboxProvider } = require("../../../modules/payment-gateways/service")
    const p = new (BenefitSandboxProvider as any)({}, {})
    const shopper = { return_url: "https://shop.example/r", gateway_status: "captured" }
    const out = await p.initiatePayment({ amount: 25, currency_code: "bhd", context: { idempotency_key: "payses_01JL8F1000000000000000001" }, data: shopper })
    const stored = { ...shopper, ...out.data } // exactly what Medusa persists
    const r = await p.authorizePayment({ data: stored })
    expect(calls.length).toBeGreaterThan(0) // BENEFIT says: not found (unpaid)
    expect(r.status).not.toBe("captured")
  })
})

describe("L8-F2 (high, fixed on main by localStandIn): a sandbox host override is honoured outside NODE_ENV=production", () => {
  it("BENEFIT_SANDBOX_HOST pointing at the live host is ignored in a non-local, non-production process", async () => {
    const prev = process.env.NODE_ENV
    process.env.NODE_ENV = "staging"
    process.env.BENEFIT_SANDBOX_HOST = "https://www.benefit-gateway.bh"
    try {
      const { inquire } = require("../gateways/benefit")
      await inquire(CREDS, "sandbox", "T1", { reference: "r", amount: 1 })
      expect(new URL(calls[0]).origin).toBe("https://www.test.benefit-gateway.bh")
    } finally {
      process.env.NODE_ENV = prev
      delete process.env.BENEFIT_SANDBOX_HOST
    }
  })
})

describe("L8-F3 (medium): hosted_json sends the shopper to whatever page the answer names", () => {
  it("the sandbox payment page must be on BENEFIT's test host", async () => {
    creds = { ...CREDS, protocol: "hosted_json" }
    reply = JSON.stringify([{ status: "1", result: "PID123:https://pay.attacker.example/collect" }])
    const { benefit } = require("../gateways/benefit")
    const co = await benefit.createCheckout(creds, "sandbox", { reference: "payses_01JL8F3", amount: 1, currency: "bhd", return_url: "https://api.sedra.one/r" })
    expect(new URL(co.redirect_url).origin).toBe("https://www.test.benefit-gateway.bh")
  })
})

describe("L8-F4 (low): redact() does not cover the inquiry's XML form", () => {
  it("a <password> element is redacted like password=...", () => {
    const { redact } = require("../gateways/types")
    expect(redact(`<id>tp</id><password>${CREDS.tranportal_password}</password>`)).not.toContain(CREDS.tranportal_password)
  })
})
