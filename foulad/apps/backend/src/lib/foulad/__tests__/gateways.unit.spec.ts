import crypto from "crypto"
import { tap } from "../gateways/tap"
import { credimax } from "../gateways/credimax"
import { benefit, decryptTrandata, encryptTrandata } from "../gateways/benefit"
import { fixed } from "../gateways/types"

/** Gateway adapters against recorded-shape fake responses (no network, no credentials). */
type Call = { url: string; init: any }
let calls: Call[] = []
function fakeFetch(handler: (url: string, init: any) => { status?: number; body: any }) {
  calls = []
  ;(global as any).fetch = async (url: string, init: any = {}) => {
    calls.push({ url, init })
    const r = handler(url, init)
    return { status: r.status ?? 200, ok: (r.status ?? 200) < 300, text: async () => (typeof r.body === "string" ? r.body : JSON.stringify(r.body)) } as any
  }
}

beforeAll(() => {
  // Use the real provider hosts in these tests (a local .env may point at a stand-in server).
  delete process.env.TAP_API_URL; delete process.env.CREDIMAX_API_BASE; delete process.env.BENEFIT_SANDBOX_URL
})

describe("amounts", () => {
  it("uses 3 decimals for BHD and 2 for USD", () => {
    expect(fixed(12.5, "bhd")).toBe("12.500")
    expect(fixed(12.5, "usd")).toBe("12.50")
  })
})

describe("Tap", () => {
  const creds = { secret_key: "sk_test_abcdefgh123", publishable_key: "pk_test_abcdefgh123" }
  it("creates a hosted charge with the session reference and returns the payment page", async () => {
    fakeFetch(() => ({ body: { id: "chg_TS1", status: "INITIATED", transaction: { url: "https://checkout.payments.tap.company?mode=page&token=x" } } }))
    const r = await tap.createCheckout(creds, "sandbox", { reference: "payses_1", amount: 3, currency: "bhd", return_url: "https://api.sedra.one/sedra/payments/return/payses_1" })
    expect(r).toEqual({ provider_ref: "chg_TS1", redirect_url: "https://checkout.payments.tap.company?mode=page&token=x" })
    const body = JSON.parse(calls[0].init.body)
    expect(calls[0].url).toBe("https://api.tap.company/v2/charges")
    expect(calls[0].init.headers.authorization).toBe("Bearer sk_test_abcdefgh123")
    expect(body).toMatchObject({ amount: 3, currency: "BHD", source: { id: "src_all" }, reference: { transaction: "payses_1" }, redirect: { url: expect.stringContaining("/return/payses_1") } })
  })
  it("maps CAPTURED, refunds and failures from the server-side lookup", async () => {
    fakeFetch(() => ({ body: { id: "chg_TS1", status: "CAPTURED", amount: 3, currency: "BHD", refunds: { amount: 1 } } }))
    expect((await tap.fetchStatus(creds, "sandbox", "chg_TS1", { reference: "payses_1" })).status).toBe("partially_refunded")
    fakeFetch(() => ({ body: { id: "chg_TS1", status: "DECLINED", amount: 3, currency: "BHD" } }))
    expect((await tap.fetchStatus(creds, "sandbox", "chg_TS1", { reference: "payses_1" })).status).toBe("failed")
  })
  it("accepts only webhooks signed with the merchant's secret key", () => {
    const body = { id: "chg_TS1", amount: 3, currency: "BHD", status: "CAPTURED", reference: { gateway: "g1", payment: "p1", transaction: "payses_1" }, transaction: { created: "1700000000000" } }
    const s = `x_idchg_TS1x_amount3.000x_currencyBHDx_gateway_referenceg1x_payment_referencep1x_statusCAPTUREDx_created1700000000000`
    const good = crypto.createHmac("sha256", creds.secret_key).update(s).digest("hex")
    expect(tap.verifyWebhook!(creds, { hashstring: good }, body)).toMatchObject({ provider_ref: "chg_TS1", status: "captured", reference: "payses_1" })
    expect(tap.verifyWebhook!(creds, { hashstring: good.replace(/.$/, "0") }, body)).toBeNull()
    expect(tap.verifyWebhook!(creds, {}, body)).toBeNull()
  })
})

describe("CrediMax (Mastercard Gateway)", () => {
  const creds = { merchant_id: "TESTFOULAD", api_password: "pw" }
  it("initiates a hosted checkout with basic auth and returns the session for the launcher page", async () => {
    fakeFetch(() => ({ body: { session: { id: "SESSION0002" }, successIndicator: "abc123" } }))
    const r = await credimax.createCheckout(creds, "sandbox", { reference: "payses_2", amount: 7.25, currency: "bhd", return_url: "https://api.sedra.one/r" })
    expect(calls[0].url).toBe("https://credimax.gateway.mastercard.com/api/rest/version/100/merchant/TESTFOULAD/session")
    expect(calls[0].init.headers.authorization).toBe(`Basic ${Buffer.from("merchant.TESTFOULAD:pw").toString("base64")}`)
    expect(JSON.parse(calls[0].init.body)).toMatchObject({ apiOperation: "INITIATE_CHECKOUT", interaction: { operation: "PURCHASE", returnUrl: "https://api.sedra.one/r" }, order: { id: "payses_2", amount: "7.250", currency: "BHD" } })
    expect(r.extra).toMatchObject({ session_id: "SESSION0002", success_indicator: "abc123" })
  })
  it("only reports captured when the order is CAPTURED and the result indicator matches", async () => {
    fakeFetch(() => ({ body: { status: "CAPTURED", amount: 7.25, currency: "BHD", totalCapturedAmount: 7.25, totalRefundedAmount: 0 } }))
    expect((await credimax.fetchStatus(creds, "sandbox", "payses_2", { reference: "payses_2", returned: { resultIndicator: "abc123" }, extra: { success_indicator: "abc123" } })).status).toBe("captured")
    expect((await credimax.fetchStatus(creds, "sandbox", "payses_2", { reference: "payses_2", returned: { resultIndicator: "zzz999" }, extra: { success_indicator: "abc123" } })).status).toBe("failed")
  })
  it("refuses any gateway host outside the Mastercard Gateway", async () => {
    await expect(credimax.createCheckout({ ...creds, gateway_host: "evil.example.com" }, "sandbox", { reference: "x", amount: 1, currency: "bhd", return_url: "https://a" })).rejects.toThrow(/Mastercard/)
  })
  it("verifies webhooks by the notification secret", () => {
    const c = { ...creds, webhook_secret: "S".repeat(32) }
    expect(credimax.verifyWebhook!(c, { "x-notification-secret": "S".repeat(32) }, { order: { id: "payses_2", status: "CAPTURED", amount: 7.25 } })).toMatchObject({ status: "captured" })
    expect(credimax.verifyWebhook!(c, { "x-notification-secret": "T".repeat(32) }, { order: { id: "payses_2" } })).toBeNull()
  })
})

describe("BENEFIT", () => {
  const creds = { tranportal_id: "123456", tranportal_password: "pw", resource_key: "A".repeat(32) }
  it("round-trips trandata with the resource key", () => {
    const enc = encryptTrandata(creds, [{ a: 1, b: "x y" }])
    expect(/^[0-9a-f]+$/.test(enc)).toBe(true)
    expect(decryptTrandata(creds, enc)).toEqual([{ a: 1, b: "x y" }])
  })
  it("posts encrypted trandata and builds the payment page URL", async () => {
    fakeFetch(() => ({ body: [{ status: "1", result: "100202312345:https://test.benefit-gateway.bh/payment/paymentpage.htm" }] }))
    const r = await benefit.createCheckout(creds, "sandbox", { reference: "payses_3abc", amount: 2, currency: "bhd", return_url: "https://api.sedra.one/r" })
    expect(calls[0].url).toBe("https://test.benefit-gateway.bh/payment/API/hosted.htm")
    const sent = JSON.parse(calls[0].init.body)[0]
    expect(decryptTrandata(creds, sent.trandata)[0]).toMatchObject({ amt: "2.000", action: "1", currencycode: "048", udf1: "payses_3abc" })
    expect(r.redirect_url).toBe("https://test.benefit-gateway.bh/payment/paymentpage.htm?PaymentID=100202312345")
  })
  it("completes only on a decrypted CAPTURED result for the same track id", async () => {
    const ok = encryptTrandata(creds, [{ result: "CAPTURED", trackId: "payses3abc", udf1: "payses_3abc", amt: "2.000", paymentId: "1", transId: "9" }])
    expect((await benefit.fetchStatus(creds, "sandbox", "payses3abc", { reference: "payses_3abc", returned: { trandata: ok } })).status).toBe("captured")
    const other = encryptTrandata(creds, [{ result: "CAPTURED", trackId: "someoneelse", udf1: "payses_3abc", amt: "2.000" }])
    expect((await benefit.fetchStatus(creds, "sandbox", "payses3abc", { reference: "payses_3abc", returned: { trandata: other } })).status).toBe("failed")
    expect((await benefit.fetchStatus(creds, "sandbox", "payses3abc", { reference: "payses_3abc", returned: { trandata: "zz" } })).status).toBe("failed")
    expect((await benefit.fetchStatus(creds, "sandbox", "payses3abc", { reference: "payses_3abc" })).status).toBe("pending")
  })
})
