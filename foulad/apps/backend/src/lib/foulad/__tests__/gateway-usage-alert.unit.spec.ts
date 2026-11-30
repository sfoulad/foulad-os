jest.mock("../email-code-limits", () => ({ alertOnce: jest.fn(async () => undefined) }))
import crypto from "crypto"
import { POST } from "../../../api/foulad/agent/gateway/usage-alert/route"
import { alertOnce } from "../email-code-limits"
import { verifiedGatewayUsageAlert } from "../client-ip"

/** The MCP gateway's daily usage alert (foulad/docs/security-standards.md): signed, one platform alert per day and level. */
const SECRET = "g".repeat(40)
const sign = (fields: string, ts: string, secret = SECRET) => crypto.createHmac("sha256", secret).update(`usage-alert:${fields}.${ts}`).digest("base64url")
const nowTs = () => String(Math.floor(Date.now() / 1000))
const body = { day: "2026-11-30", percent: 80, count: 80123, misses: 512, allowance: 100000 }
const call = async (b: any, headers: Record<string, string>) => {
  const res: any = { statusCode: 200, setHeader() {}, status(c: number) { this.statusCode = c; return this }, json(x: any) { this.body = x; return this } }
  await POST({ body: b, headers, scope: {} } as any, res)
  return res
}

describe("POST /sedra/agent/gateway/usage-alert", () => {
  let saved: string | undefined
  beforeAll(() => { saved = process.env.MCP_GATEWAY_SHARED_SECRET; process.env.MCP_GATEWAY_SHARED_SECRET = SECRET })
  afterAll(() => { if (saved === undefined) delete process.env.MCP_GATEWAY_SHARED_SECRET; else process.env.MCP_GATEWAY_SHARED_SECRET = saved })
  beforeEach(() => (alertOnce as jest.Mock).mockClear())

  it("a signed alert notifies platform administrators once per day and level", async () => {
    const ts = nowTs()
    const res = await call(body, { "x-sedra-alert-ts": ts, "x-sedra-alert-sig": sign("2026-11-30:80:80123", ts) })
    expect(res.statusCode).toBe(200)
    expect(alertOnce).toHaveBeenCalledWith({}, "mcp_usage:2026-11-30:80", expect.stringContaining("80%"), expect.stringContaining("80123"))
  })

  it("refuses unsigned, wrongly signed, tampered or stale alerts (401) and never alerts", async () => {
    const ts = nowTs(), old = String(Math.floor(Date.now() / 1000) - 120)
    for (const [b, h] of [
      [body, {}],
      [body, { "x-sedra-alert-ts": ts, "x-sedra-alert-sig": sign("2026-11-30:80:80123", ts, "h".repeat(40)) }],
      [{ ...body, percent: 50 }, { "x-sedra-alert-ts": ts, "x-sedra-alert-sig": sign("2026-11-30:80:80123", ts) }],
      [body, { "x-sedra-alert-ts": old, "x-sedra-alert-sig": sign("2026-11-30:80:80123", old) }],
    ] as const) expect((await call(b, h as any)).statusCode).toBe(401)
    expect(alertOnce).not.toHaveBeenCalled()
    expect((await call({ day: "x" }, {})).statusCode).toBe(400)
  })

  it("a short shared secret is never accepted", () => {
    const ts = nowTs()
    expect(verifiedGatewayUsageAlert({ "x-sedra-alert-ts": ts, "x-sedra-alert-sig": sign("a", ts, "short") } as any, "a", "short")).toBe(false)
  })
})
