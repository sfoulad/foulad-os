import crypto from "crypto"
import FouladSandboxPaymentProvider from "../service"

const provider = new FouladSandboxPaymentProvider({ logger: console } as any, { webhookSecret: "whsec_test" })

describe("foulad-sandbox payment provider", () => {
  it("authorizes the success scenario and declines the decline scenario", async () => {
    const init = await provider.initiatePayment({ amount: 12.5, currency_code: "bhd", data: {} } as any)
    expect(init.id).toMatch(/^sbx_/)
    expect((await provider.authorizePayment({ data: init.data } as any)).status).toBe("authorized")
    expect((await provider.authorizePayment({ data: { ...init.data, scenario: "decline" } } as any)).status).toBe("error")
  })
  it("keeps pending payments pending until a webhook authorizes them", async () => {
    expect((await provider.authorizePayment({ data: { scenario: "pending" } } as any)).status).toBe("pending")
  })
  it("refuses over-refunds", async () => {
    await expect(provider.refundPayment({ amount: 20, data: { amount: 10, refunded: 0 } } as any)).rejects.toThrow(/exceeds/)
    const ok = await provider.refundPayment({ amount: 4, data: { amount: 10, refunded: 5 } } as any)
    expect(ok.data!.refunded).toBe(9)
  })
  it("verifies webhook signatures and ignores forged ones", async () => {
    const raw = JSON.stringify({ type: "payment.captured", session_id: "payses_1", amount: 5 })
    const sig = crypto.createHmac("sha256", "whsec_test").update(raw).digest("hex")
    const good = await provider.getWebhookActionAndData({ data: JSON.parse(raw), rawData: raw, headers: { "x-foulad-sandbox-signature": sig } } as any)
    expect(good.action).toBe("captured")
    const bad = await provider.getWebhookActionAndData({ data: JSON.parse(raw), rawData: raw, headers: { "x-foulad-sandbox-signature": "00" } } as any)
    expect(bad.action).toBe("failed")
  })
})
