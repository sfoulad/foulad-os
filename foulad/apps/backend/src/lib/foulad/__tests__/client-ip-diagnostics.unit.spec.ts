jest.mock("../actor", () => ({ actorFromUser: jest.fn() }))
import { GET } from "../../../api/foulad/app/diagnostics/client-ip/route"
import { verifyDev } from "../app-auth"

/** GET /sedra/app/diagnostics/client-ip: indistinguishable from an unknown route without the developer secret. */
async function call(headers: Record<string, string | undefined>, remoteAddress = "10.0.0.5") {
  let status = 200, body: any, answered = false, nextArgs: unknown[] | null = null
  const res: any = { setHeader: () => res, status: (s: number) => { status = s; return res }, json: (b: any) => { answered = true; body = b; return res } }
  await GET({ headers, socket: { remoteAddress }, query: {} } as any, res, ((...a: unknown[]) => { nextArgs = a }) as any)
  return { status, body, answered, nextArgs }
}

describe("client IP diagnostics", () => {
  const prev = { dev: process.env.FOULAD_DEV_AUTH_SECRET, hdr: process.env.SEDRA_TRUSTED_IP_HEADER }
  afterEach(() => { process.env.FOULAD_DEV_AUTH_SECRET = prev.dev; process.env.SEDRA_TRUSTED_IP_HEADER = prev.hdr })

  it("passes on to the framework's unknown-route 404 when the secret is unset, missing or wrong (no 401, no body)", async () => {
    delete process.env.FOULAD_DEV_AUTH_SECRET
    for (const h of [{ "x-sedra-dev-secret": "x".repeat(40) }, {}]) {
      const r = await call(h)
      expect(r.answered).toBe(false)
      expect(r.nextArgs).toEqual([]) // next() without an error: Express answers exactly as for a path that does not exist
    }
    process.env.FOULAD_DEV_AUTH_SECRET = "d".repeat(40)
    for (const h of [{ "x-sedra-dev-secret": "x".repeat(40) }, { "x-sedra-dev-secret": "d".repeat(39) }, {}]) {
      const r = await call(h)
      expect(r.answered).toBe(false)
      expect(r.nextArgs).toEqual([])
    }
  })

  it("the developer sign-in keeps its own behaviour (404 when unset, 401 when wrong)", () => {
    delete process.env.FOULAD_DEV_AUTH_SECRET
    expect(() => verifyDev("x".repeat(40), "a@b.co")).toThrow(/Not found/)
    process.env.FOULAD_DEV_AUTH_SECRET = "d".repeat(40)
    expect(() => verifyDev("x".repeat(40), "a@b.co")).toThrow(/Invalid developer secret/)
  })

  it("with the secret: the chosen source, the IP and the caller's own candidate headers (forged X-Real-IP ignored)", async () => {
    process.env.FOULAD_DEV_AUTH_SECRET = "d".repeat(40)
    delete process.env.SEDRA_TRUSTED_IP_HEADER
    const r = await call({ "x-sedra-dev-secret": "d".repeat(40), "x-real-ip": "1.1.1.1", "x-forwarded-for": "6.6.6.6, 203.0.113.7" })
    expect(r.answered).toBe(true)
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ ip: "203.0.113.7", source: "x_forwarded_for_rightmost", trusted_header: null, socket_address: "10.0.0.5" })
    expect(r.body.candidate_headers).toMatchObject({ "x-real-ip": "1.1.1.1", "x-forwarded-for": "6.6.6.6, 203.0.113.7", "cf-connecting-ip": null })
    // The developer secret is never echoed.
    expect(JSON.stringify(r.body)).not.toContain("d".repeat(40))
  })
})
