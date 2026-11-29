import crypto from "crypto"

/**
 * BENEFIT server-to-server verification (inquiry, action 8). A capture is recorded only from Sedra's own inquiry to
 * BENEFIT matching track id, amount, currency and a paid result; browser-delivered trandata never counts.
 * Fake fetch only (no BENEFIT contact); fictional credentials.
 */
const events: any[] = []
const CREDS = { tranportal_id: "fictiontp01", tranportal_password: "p&ss<w>rd", resource_key: "B".repeat(32) }
const ACCOUNT = { id: "mpa_b", tenant_id: "ten_1", provider: "benefit", mode: "sandbox" }
let returned: any = undefined
let sessionData: any = {}

jest.mock("../root-container", () => ({ rootContainer: () => ({ resolve: () => ({ listPayments: async () => [] }) }) }))
jest.mock("../gateway-runtime", () => ({
  PUBLIC_API: () => "https://api.sedra.one",
  accountById: async () => ACCOUNT,
  enabledAccount: async () => ACCOUNT,
  credentialsOf: () => CREDS,
  assertReturnUrl: async (_c: any, _t: any, u: string) => u,
  tenantOfSession: async () => "ten_1",
  tenantName: async () => "Fictional Shop",
  liveAllowed: () => false,
  lastReturn: async () => returned,
  sessionOf: async (_c: any, id: string) => ({ id, data: sessionData }),
  sessionEvents: async () => [],
  recordEvent: async (_c: any, _a: any, kind: string, detail: any) => { events.push({ kind, detail }) },
  recordEventOnce: async (_c: any, _a: any, kind: string, detail: any) => { events.push({ kind, detail }); return true },
}))

const B = require("../gateways/benefit")
const { benefit, inquire, parseTranPipeXml, BENEFIT_CHECKOUT_APPROVED } = B

let calls: Array<{ url: string; init: any }> = []
let reply: { status?: number; text: string } = { text: "" }
const xml = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `<${k}>${v}</${k}>`).join("")
const paid = (o: Record<string, string> = {}) => xml({ result: "CAPTURED", trackid: "TRACK0001", amt: "25.000", tranid: "TRN1", paymentid: "PID1", ref: "R1", auth: "A1", udf1: "payses_B1", ...o })

beforeEach(() => {
  events.length = 0
  calls = []
  returned = undefined
  reply = { text: paid() }
  delete process.env.BENEFIT_SANDBOX_HOST; delete process.env.BENEFIT_LIVE_HOST
  sessionData = { gateway: "benefit", mode: "sandbox", tenant_id: "ten_1", account_id: "mpa_b", reference: "payses_B1", provider_ref: "TRACK0001", amount: 25, currency_code: "bhd" }
  ;(global as any).fetch = async (url: string, init: any = {}) => {
    calls.push({ url, init })
    return { status: reply.status ?? 200, ok: (reply.status ?? 200) < 300, text: async () => reply.text } as any
  }
})
const want = { reference: "payses_B1", amount: 25 }

describe("inquiry request", () => {
  it("posts the merchant kit's XML action 8 to BENEFIT's tranPipe on the test host, escaping values", async () => {
    await inquire(CREDS, "sandbox", "TRACK0001", want)
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe("https://www.test.benefit-gateway.bh/payment/tranPipe.htm?param=tranInit")
    expect(calls[0].init.method).toBe("POST")
    expect(calls[0].init.headers["content-type"]).toBe("application/xml")
    const body = calls[0].init.body as string
    expect(body.startsWith("<request>") && body.endsWith("</request>")).toBe(true)
    const f = parseTranPipeXml(body)
    expect(f).toMatchObject({ id: "fictiontp01", action: "8", amt: "25.000", currencycode: "048", trackid: "TRACK0001", transid: "TRACK0001", udf5: "TrackID" })
    expect(body).toContain("<password>p&amp;ss&lt;w&gt;rd</password>")
  })
  it("uses the live host for live accounts and ignores host overrides in production", async () => {
    await inquire(CREDS, "live", "T", want)
    expect(calls[0].url.startsWith("https://www.benefit-gateway.bh/payment/tranPipe.htm")).toBe(true)
    const env = process.env.NODE_ENV
    process.env.BENEFIT_SANDBOX_HOST = "http://localhost:9315"
    try {
      process.env.NODE_ENV = "production"
      await inquire(CREDS, "sandbox", "T", want)
      expect(calls[1].url.startsWith("https://www.test.benefit-gateway.bh/")).toBe(true)
    } finally {
      process.env.NODE_ENV = env
    }
  })
  it("needs the tranportal id and password", async () => {
    await expect(inquire({ resource_key: "x" }, "sandbox", "T", want)).rejects.toMatchObject({ reason: "invalid_credentials" })
    expect(calls).toHaveLength(0)
  })
})

describe("inquiry result", () => {
  const run = async (text: string, status = 200) => { reply = { text, status }; return inquire(CREDS, "sandbox", "TRACK0001", want) }
  it("CAPTURED or APPROVED with the same track id, amount and reference is a capture", async () => {
    expect(await run(paid())).toMatchObject({ status: "captured", amount: 25, captured: 25, currency: "bhd", raw_status: "CAPTURED", detail: { source: "server_inquiry", trans_id: "TRN1", payment_id: "PID1" } })
    expect((await run(paid({ result: "APPROVED" }))).status).toBe("captured")
    expect((await run(paid({ currencycode: "048" }))).status).toBe("captured")
  })
  it("fails closed on any mismatch", async () => {
    expect(await run(paid({ amt: "1.000" }))).toMatchObject({ status: "failed", raw_status: "INQUIRY_AMOUNT_MISMATCH" })
    expect(await run(paid({ amt: "" }))).toMatchObject({ status: "failed", raw_status: "INQUIRY_AMOUNT_MISMATCH" })
    expect(await run(paid({ amt: "25.001" }))).toMatchObject({ status: "failed" })
    expect(await run(paid({ trackid: "TRACK0002" }))).toMatchObject({ status: "failed", raw_status: "INQUIRY_REFERENCE_MISMATCH" })
    expect(await run(paid({ udf1: "payses_OTHER" }))).toMatchObject({ status: "failed", raw_status: "INQUIRY_REFERENCE_MISMATCH" })
    expect(await run(paid({ currencycode: "840" }))).toMatchObject({ status: "failed", raw_status: "INQUIRY_REFERENCE_MISMATCH" })
    const noTrack = paid().replace(/<trackid>[^<]*<\/trackid>/, "")
    expect((await run(noTrack)).status).toBe("failed")
  })
  it("declines and cancellations are final only when they are about this payment", async () => {
    expect(await run(paid({ result: "NOT CAPTURED" }))).toMatchObject({ status: "failed", raw_status: "NOT CAPTURED" })
    expect((await run(paid({ result: "DENIED BY RISK" }))).status).toBe("failed")
    expect((await run(paid({ result: "CANCELED" }))).status).toBe("canceled")
    expect((await run(paid({ result: "NOT CAPTURED", trackid: "OTHER" }))).raw_status).toBe("INQUIRY_REFERENCE_MISMATCH")
  })
  it("not found, errors, empty or unknown answers stay pending", async () => {
    expect(await run(xml({ error_code_tag: "IPAY0100263", error_text: "Transaction not found" }))).toMatchObject({ status: "pending", raw_status: "INQUIRY_NOT_FOUND" })
    expect(await run(xml({ error_code_tag: "IPAY0100015", error_text: "Invalid tranportal password" }))).toMatchObject({ status: "pending", raw_status: "INQUIRY_ERROR" })
    expect(await run("")).toMatchObject({ status: "pending", raw_status: "INQUIRY_NO_RESULT" })
    expect(await run("<html>oops</html>")).toMatchObject({ status: "pending" })
    expect(await run(paid({ result: "INITIALIZED" }))).toMatchObject({ status: "pending" })
    await expect(run("", 503)).rejects.toMatchObject({ reason: "provider_error" })
  })
  it("never echoes the password into errors or results", async () => {
    const out = JSON.stringify([await run(xml({ error_code_tag: "IPAY0100015", error_text: `bad password ${CREDS.tranportal_password}` })), await run(paid())])
    expect(out).not.toContain(CREDS.tranportal_password)
  })
  it("parses only flat tags and bounds the input", () => {
    expect(parseTranPipeXml("<result>CAPTURED</result><amt>1</amt><x><y>z</y></x>")).toMatchObject({ result: "CAPTURED", amt: "1", y: "z" })
    expect(Object.keys(parseTranPipeXml("<a>" + "x".repeat(600) + "</a>"))).toHaveLength(0)
    expect(parseTranPipeXml("x".repeat(70000) + "<result>CAPTURED</result>")).toEqual({})
  })
})

describe("fetchStatus never uses browser data", () => {
  const T = "TRACK0001"
  const enc = (text: string) => { const c = crypto.createCipheriv("aes-256-cbc", Buffer.from(CREDS.resource_key), Buffer.from("PGKEYENCDECIVSPC")); return Buffer.concat([c.update(text, "utf8"), c.final()]).toString("hex") }
  it("a genuine-looking CAPTURED trandata with no capture at BENEFIT stays pending", async () => {
    reply = { text: xml({ error_code_tag: "IPAY0100263", error_text: "Transaction not found" }) }
    const trandata = enc(`paymentid=1&result=CAPTURED&tranid=T&trackid=${T}&amt=25.000&udf1=payses_B1&`)
    const s = await benefit.fetchStatus(CREDS, "sandbox", T, { reference: "payses_B1", returned: { trandata }, extra: sessionData })
    expect(s.status).toBe("pending")
    expect(calls[0].init.body).not.toContain(trandata)
  })
  it("an ErrorText in the browser cannot fail a payment BENEFIT captured", async () => {
    const s = await benefit.fetchStatus(CREDS, "sandbox", T, { reference: "payses_B1", returned: { ErrorText: "IPAY0100114" }, extra: sessionData })
    expect(s.status).toBe("captured")
  })
  it("without the session amount and BHD there is nothing to verify against (no request)", async () => {
    expect((await benefit.fetchStatus(CREDS, "sandbox", T, { reference: "payses_B1" })).status).toBe("pending")
    expect((await benefit.fetchStatus(CREDS, "sandbox", T, { reference: "payses_B1", extra: { ...sessionData, currency_code: "usd" } })).status).toBe("pending")
    expect((await benefit.fetchStatus(CREDS, "sandbox", T, { reference: "payses_B1", extra: { ...sessionData, amount: 0 } })).status).toBe("pending")
    expect(calls).toHaveLength(0)
  })
})

describe("checkout switch (owner approval)", () => {
  it("is off: adapter, Medusa provider and catalog all keep BENEFIT closed", async () => {
    expect(BENEFIT_CHECKOUT_APPROVED).toBe(false)
    await expect(benefit.createCheckout(CREDS, "sandbox", { reference: "payses_B1", amount: 1, currency: "bhd", return_url: "https://api.sedra.one/r" })).rejects.toMatchObject({ reason: "benefit_server_confirmation_pending" })
    const { providerOf } = require("../payment-providers")
    expect(providerOf("benefit").checkout_blocked).toBe("benefit_server_confirmation_pending")
    const { BenefitSandboxProvider } = require("../../../modules/payment-gateways/service")
    await expect(new (BenefitSandboxProvider as any)({}, {}).initiatePayment({ amount: 1, currency_code: "bhd", data: { return_url: "https://shop.sedra.one/done" }, context: { idempotency_key: "payses_B1" } })).rejects.toThrow(/benefit_server_confirmation_pending/)
    expect(calls).toHaveLength(0)
  })
})

describe("Medusa provider (runtime) with the inquiry", () => {
  const { BenefitSandboxProvider } = require("../../../modules/payment-gateways/service")
  const p = () => new (BenefitSandboxProvider as any)({}, {})
  it("authorizes only from a matching server inquiry", async () => {
    expect((await p().authorizePayment({ data: sessionData })).status).toBe("captured")
    reply = { text: xml({ error_code_tag: "IPAY0100263" }) }
    expect((await p().authorizePayment({ data: sessionData })).status).toBe("pending")
  })
  it("a browser CAPTURED with an inquiry for another amount is refused and recorded", async () => {
    returned = { trandata: "00".repeat(32) }
    reply = { text: paid({ amt: "1.000" }) }
    const r = await p().authorizePayment({ data: sessionData })
    expect(r.status).toBe("error")
    expect(events.some((e) => e.kind === "provider_mismatch" && e.detail.raw_status === "INQUIRY_AMOUNT_MISMATCH")).toBe(true)
  })
  it("refunds stay refused (separate BENEFIT certification)", async () => {
    await expect(p().refundPayment({ data: { ...sessionData, gateway_status: "captured" }, amount: 1, context: { idempotency_key: "k" } })).rejects.toThrow()
  })
})
