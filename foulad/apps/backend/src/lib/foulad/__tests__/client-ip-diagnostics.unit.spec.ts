jest.mock("../actor", () => ({ actorFromUser: jest.fn() }))
import { GET } from "../../../api/foulad/app/diagnostics/client-ip/route"

/** GET /sedra/app/diagnostics/client-ip: dev-secret guarded, shows only the caller's own request view. */
function call(headers: Record<string, string>, remoteAddress = "10.0.0.5") {
  let status = 200, body: any
  const res: any = { setHeader: () => res, status: (s: number) => { status = s; return res }, json: (b: any) => { body = b; return res } }
  return GET({ headers, path: "/sedra/app/diagnostics/client-ip", socket: { remoteAddress }, query: {}, scope: {} } as any, res).then(() => ({ status, body }))
}

describe("client IP diagnostics", () => {
  const prev = { dev: process.env.FOULAD_DEV_AUTH_SECRET, hdr: process.env.SEDRA_TRUSTED_IP_HEADER }
  afterEach(() => { process.env.FOULAD_DEV_AUTH_SECRET = prev.dev; process.env.SEDRA_TRUSTED_IP_HEADER = prev.hdr })

  it("does not exist without the developer secret configured, and refuses a wrong secret", async () => {
    delete process.env.FOULAD_DEV_AUTH_SECRET
    expect((await call({ "x-sedra-dev-secret": "x".repeat(40) })).status).toBe(404)
    process.env.FOULAD_DEV_AUTH_SECRET = "d".repeat(40)
    expect((await call({ "x-sedra-dev-secret": "x".repeat(40) })).status).toBe(401)
    expect((await call({})).status).toBe(401)
  })

  it("shows the chosen source, the IP and the caller's own candidate headers (forged X-Real-IP ignored by default)", async () => {
    process.env.FOULAD_DEV_AUTH_SECRET = "d".repeat(40)
    delete process.env.SEDRA_TRUSTED_IP_HEADER
    const r = await call({ "x-sedra-dev-secret": "d".repeat(40), "x-real-ip": "1.1.1.1", "x-forwarded-for": "6.6.6.6, 203.0.113.7" })
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ ip: "203.0.113.7", source: "x_forwarded_for_rightmost", trusted_header: null, socket_address: "10.0.0.5" })
    expect(r.body.candidate_headers).toMatchObject({ "x-real-ip": "1.1.1.1", "x-forwarded-for": "6.6.6.6, 203.0.113.7", "cf-connecting-ip": null })
    // The developer secret is never echoed.
    expect(JSON.stringify(r.body)).not.toContain("d".repeat(40))
  })
})
