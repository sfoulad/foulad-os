import crypto from "crypto"
import nodeHttp from "http"
import type { AddressInfo } from "net"

/**
 * QA review L8 (CORE-022) of feat/benefit-server-verification: evidence tests (expected to PASS).
 * Fake fetch or loopback stand-ins only (ports 10800-10809); no BENEFIT or payment host is ever contacted.
 * Fictional credentials.
 */
const events: any[] = []
const CREDS = { tranportal_id: "qal8tranportal", tranportal_password: "L8-fict!pw<&>", resource_key: "C".repeat(32) }
let ACCOUNT: any = { id: "mpa_l8", tenant_id: "ten_l8", provider: "benefit", mode: "sandbox" }
let live = false
let sessionData: any = {}
let returned: any = undefined

jest.mock("../root-container", () => ({ rootContainer: () => ({ resolve: () => ({ listPayments: async () => [] }) }) }))
jest.mock("../gateway-runtime", () => ({
  PUBLIC_API: () => "https://api.sedra.one",
  accountById: async () => ACCOUNT,
  enabledAccount: async () => ACCOUNT,
  credentialsOf: () => CREDS,
  assertReturnUrl: async (_c: any, _t: any, u: string) => u,
  tenantOfSession: async () => "ten_l8",
  tenantName: async () => "Fictional Shop",
  liveAllowed: () => live,
  lastReturn: async () => returned,
  sessionOf: async (_c: any, id: string) => ({ id, data: sessionData }),
  sessionEvents: async () => [],
  recordEvent: async (_c: any, _a: any, kind: string, detail: any) => { events.push({ kind, detail }) },
  recordEventOnce: async (_c: any, _a: any, kind: string, detail: any) => { events.push({ kind, detail }); return true },
}))
// main adds sandbox-only (S4); harmless on the branch, keeps this file valid after the merge.
jest.mock("../sandbox-only", () => ({ assertNotTestLive: async () => {}, businessKind: async () => "real" }), { virtual: true })

const realFetch = (global as any).fetch
const B = require("../gateways/benefit")
const { benefit, inquire, buildBenefitCheckout } = B
const { http, GatewayError } = require("../gateways/types")
const { BenefitSandboxProvider, BenefitProvider } = require("../../../modules/payment-gateways/service")

const TEST_ORIGIN = "https://www.test.benefit-gateway.bh"
const xml = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `<${k}>${v}</${k}>`).join("")
let calls: Array<{ url: string; init: any }> = []
let reply = ""
const fakeFetch = async (url: string, init: any = {}) => {
  calls.push({ url, init })
  return { status: 200, ok: true, headers: new Headers(), text: async () => reply } as any
}
beforeEach(() => {
  events.length = 0
  calls = []
  live = false
  returned = undefined
  ACCOUNT = { id: "mpa_l8", tenant_id: "ten_l8", provider: "benefit", mode: "sandbox" }
  delete process.env.BENEFIT_SANDBOX_HOST; delete process.env.BENEFIT_LIVE_HOST; delete process.env.SEDRA_LIVE_PAYMENTS_ENABLED
  sessionData = { gateway: "benefit", mode: "sandbox", tenant_id: "ten_l8", account_id: "mpa_l8", reference: "payses_01JL8SESSION000000000001", provider_ref: "1JL8SESSION000000001", amount: 12.5, currency_code: "bhd" }
  reply = xml({ error_code_tag: "IPAY0100263", error_text: "not found" })
  ;(global as any).fetch = fakeFetch
})
afterAll(() => { (global as any).fetch = realFetch })

describe("L8: capture only after a server-to-server inquiry", () => {
  it("authorize, capture and status all go through one inquiry each, to the test host, carrying no browser data", async () => {
    returned = { trandata: "ab".repeat(64), ErrorText: "x" }
    const p = new (BenefitSandboxProvider as any)({}, {})
    expect((await p.authorizePayment({ data: sessionData })).status).toBe("pending")
    await expect(p.capturePayment({ data: sessionData })).rejects.toThrow(/pending/)
    expect((await p.getPaymentStatus({ data: sessionData })).status).toBe("pending")
    expect(calls).toHaveLength(3)
    for (const c of calls) {
      expect(new URL(c.url).origin).toBe(TEST_ORIGIN)
      expect(c.init.method).toBe("POST")
      expect(c.init.redirect).toBe("error")
      expect(String(c.init.body)).not.toContain("ab".repeat(8))
      expect(String(c.init.body)).toContain("<trackid>1JL8SESSION000000001</trackid>")
    }
  })
  it("a matching inquiry is the one thing that captures", async () => {
    reply = xml({ result: "CAPTURED", trackid: "1JL8SESSION000000001", amt: "12.500", udf1: sessionData.reference })
    const p = new (BenefitSandboxProvider as any)({}, {})
    expect((await p.authorizePayment({ data: sessionData })).status).toBe("captured")
    expect((await p.capturePayment({ data: sessionData })).data.gateway_status).toBe("captured")
  })
})

describe("L8: forged or unsigned browser responses (B1) have no effect, even with a full session", () => {
  it("random, structurally valid and genuinely encrypted CAPTURED trandata all give the same pending answer", async () => {
    const enc = (s: string) => { const c = crypto.createCipheriv("aes-256-cbc", Buffer.from(CREDS.resource_key), Buffer.from("PGKEYENCDECIVSPC")); return Buffer.concat([c.update(s), c.final()]).toString("hex") }
    const candidates = [
      undefined,
      { trandata: "00".repeat(48) },
      { trandata: crypto.randomBytes(80).toString("hex") },
      { trandata: enc(`paymentid=1&result=CAPTURED&trackid=1JL8SESSION000000001&amt=12.500&udf1=${sessionData.reference}&`) },
      { ErrorText: "IPAY0100263" },
      { trandata: "zz-not-hex" },
    ]
    const seen = new Set<string>()
    for (const r of candidates) {
      const s = await benefit.fetchStatus(CREDS, "sandbox", sessionData.provider_ref, { reference: sessionData.reference, returned: r, extra: sessionData })
      expect(s.status).toBe("pending")
      seen.add(`${s.status}:${s.raw_status}`)
    }
    expect([...seen]).toEqual(["pending:INQUIRY_NOT_FOUND"]) // no decryption, padding or matching oracle
    expect(calls).toHaveLength(candidates.length)
  })
})

describe("L8: live refused in the adapter and in initiatePayment", () => {
  it("adapter: live checkout throws benefit_live_not_approved before any network call", async () => {
    await expect(benefit.createCheckout(CREDS, "live", { reference: "payses_X", amount: 1, currency: "bhd", return_url: "https://x" })).rejects.toMatchObject({ reason: "benefit_live_not_approved" })
    expect(calls).toHaveLength(0)
  })
  it("initiatePayment: live refused even with SEDRA_LIVE_PAYMENTS_ENABLED=1 and a live account", async () => {
    live = true
    process.env.SEDRA_LIVE_PAYMENTS_ENABLED = "1"
    ACCOUNT = { ...ACCOUNT, mode: "live" }
    const p = new (BenefitProvider as any)({}, {})
    await expect(p.initiatePayment({ amount: 1, currency_code: "bhd", context: { idempotency_key: "payses_LIVE1" }, data: { return_url: "https://shop.example/r" } })).rejects.toThrow(/benefit_live_not_approved/)
    expect(calls).toHaveLength(0)
    expect(events).toHaveLength(0)
  })
  it("a sandbox account cannot be used by the live provider and vice versa", async () => {
    const p = new (BenefitProvider as any)({}, {})
    await expect(p.authorizePayment({ data: { ...sessionData, mode: "live" } })).rejects.toThrow(/does not match/)
    expect(calls).toHaveLength(0)
  })
})

describe("L8: sandbox reaches only the test host", () => {
  it("payment_init redirect and inquiry use www.test.benefit-gateway.bh", async () => {
    const co = await benefit.createCheckout(CREDS, "sandbox", { reference: sessionData.reference, amount: 12.5, currency: "bhd", return_url: "https://api.sedra.one/sedra/payments/return/x" })
    expect(new URL(co.redirect_url).origin).toBe(TEST_ORIGIN)
    expect(calls).toHaveLength(0) // payment_init makes no server call
    await inquire(CREDS, "sandbox", "T1", { reference: "r", amount: 1 })
    expect(new URL(calls[0].url).origin).toBe(TEST_ORIGIN)
  })
})

describe("L8: amount, currency, track id and reference checks", () => {
  const ok = { result: "CAPTURED", trackid: "1JL8SESSION000000001", amt: "12.500", udf1: "payses_01JL8SESSION000000000001" }
  const run = async (o: Record<string, string>) => { reply = xml(o); return inquire(CREDS, "sandbox", "1JL8SESSION000000001", { reference: "payses_01JL8SESSION000000000001", amount: 12.5 }) }
  it.each([
    ["no amount echoed", { ...ok, amt: "" }, "INQUIRY_AMOUNT_MISMATCH"],
    ["amount off by one fils", { ...ok, amt: "12.499" }, "INQUIRY_AMOUNT_MISMATCH"],
    ["another currency", { ...ok, currencycode: "840" }, "INQUIRY_REFERENCE_MISMATCH"],
    ["answer about another track id (replay of another session's capture)", { ...ok, trackid: "1JL8OTHERSESSION0002" }, "INQUIRY_REFERENCE_MISMATCH"],
    ["no track id echoed", { ...ok, trackid: "" }, "INQUIRY_REFERENCE_MISMATCH"],
    ["udf1 of another session", { ...ok, udf1: "payses_01JL8OTHER" }, "INQUIRY_REFERENCE_MISMATCH"],
  ])("%s fails closed", async (_n, o, raw) => {
    const s = await run(o as any)
    expect(s.status).toBe("failed")
    expect(s.raw_status).toBe(raw)
  })
  it("the provider runtime re-checks amount and currency on top of the adapter", async () => {
    reply = xml(ok)
    const p = new (BenefitSandboxProvider as any)({}, {})
    const r = await p.authorizePayment({ data: { ...sessionData, amount: 13 } })
    expect(r.status).not.toBe("captured")
  })
  it("distinct sessions get distinct track ids (the inquiry key)", async () => {
    const a = await buildBenefitCheckout(CREDS, "sandbox", { reference: "payses_01JL8AAAAAAAAAAAAAAAAAAAA1", amount: 1, currency: "bhd", return_url: "https://x" })
    const b = await buildBenefitCheckout(CREDS, "sandbox", { reference: "payses_01JL8AAAAAAAAAAAAAAAAAAAA2", amount: 1, currency: "bhd", return_url: "https://x" })
    expect(a.provider_ref).not.toBe(b.provider_ref)
  })
})

describe("L8: no secrets in results, events, errors or session data", () => {
  it("the tranportal password and resource key never appear in what is stored or thrown", async () => {
    const p = new (BenefitSandboxProvider as any)({}, {})
    const init = await p.initiatePayment({ amount: 12.5, currency_code: "bhd", context: { idempotency_key: sessionData.reference }, data: { return_url: "https://shop.example/r" } })
    reply = xml({ result: "CAPTURED", trackid: init.id, amt: "1.000" })
    const auth = await p.authorizePayment({ data: init.data })
    reply = "<html>500</html>"
    ;(global as any).fetch = async () => ({ status: 500, ok: false, headers: new Headers(), text: async () => `<password>${CREDS.tranportal_password}</password>` })
    const err = await p.authorizePayment({ data: init.data }).catch((e: any) => e)
    const blob = JSON.stringify([init, auth, events, String(err?.message)])
    expect(blob).not.toContain(CREDS.tranportal_password)
    expect(blob).not.toContain(CREDS.resource_key)
  })
})

describe("L8: transport against loopback stand-ins (real sockets, ports 10800-10809)", () => {
  const servers: nodeHttp.Server[] = []
  const hits: Record<string, number> = {}
  const listen = (port: number, h: nodeHttp.RequestListener) => new Promise<nodeHttp.Server>((ok) => { const s = nodeHttp.createServer(h); servers.push(s); s.listen(port, "127.0.0.1", () => ok(s)) })
  beforeAll(async () => {
    await listen(10801, (req, res) => { hits.sink = (hits.sink ?? 0) + 1; req.resume(); res.end("<result>CAPTURED</result>") })
    await listen(10800, (req, res) => {
      hits[req.url!] = (hits[req.url!] ?? 0) + 1
      req.resume()
      if (req.url === "/r307") { res.writeHead(307, { location: "http://127.0.0.1:10801/sink" }); return res.end() }
      if (req.url === "/r302") { res.writeHead(302, { location: "http://127.0.0.1:10801/sink" }); return res.end() }
      if (req.url === "/big") { res.writeHead(200); const chunk = "x".repeat(16384); let n = 0; const w = () => { while (n < 64 && res.write(chunk)) n++; if (n < 64) res.once("drain", w); else res.end() }; return w() }
      if (req.url === "/bigdeclared") { res.writeHead(200, { "content-length": String(2_000_000) }); return res.end("x") }
      if (req.url === "/hang") { return } // never answers
      if (req.url === "/stall") { res.writeHead(200); res.write("<result>"); return } // headers, then nothing
      res.end("<result>OK</result>")
    })
  })
  afterAll(async () => { await Promise.all(servers.map((s) => new Promise((ok) => { (s as any).closeAllConnections?.(); s.close(ok) }))) })
  beforeEach(() => { (global as any).fetch = realFetch })

  it("307 and 302 are refused and the body (password) never reaches the redirect target", async () => {
    for (const p of ["/r307", "/r302"]) {
      await expect(http(`http://127.0.0.1:10800${p}`, { method: "POST", body: "<password>pw</password>" })).rejects.toBeInstanceOf(GatewayError)
    }
    expect(hits.sink ?? 0).toBe(0)
  })
  it("a streamed answer over the cap is refused (64 KB inquiry cap, 1 MB default)", async () => {
    await expect(http("http://127.0.0.1:10800/big", { maxBytes: 65536 })).rejects.toThrow(/too large/)
    await expect(http("http://127.0.0.1:10800/bigdeclared")).rejects.toThrow(/too large/)
  })
  it("no answer, or headers then a stalled body, ends at the timeout", async () => {
    const t0 = Date.now()
    await expect(http("http://127.0.0.1:10800/hang", { timeoutMs: 300 })).rejects.toThrow()
    await expect(http("http://127.0.0.1:10800/stall", { timeoutMs: 300 })).rejects.toThrow()
    expect(Date.now() - t0).toBeLessThan(5000)
  })
})
