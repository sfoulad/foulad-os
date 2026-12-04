import {
  APPLY_EVENT_PATH, ERP_MAX_BODY_BYTES, applyEventBody, classifyResponse, erpGatewayConfig, newNonce, sendSigned, signRequest, signedHeaders, signingString,
} from "../erp/client"

/**
 * The fixed vector below was produced by the ERP gateway's own Python (sfoulad/sedra-erp gateway/sedra_erp_gateway.py
 * signing_string() and sign()), with a made-up secret, a body with Arabic text (UTF-8) and null:
 *   sign("test-vector-secret-not-real", "POST", "/api/method/sedra_erp.api.apply_event", "sb0123abcd",
 *        "1800000000", "nonce-0123456789abcdef", body)
 */
const SECRET = "test-vector-secret-not-real"
const BODY = Buffer.from('{"company":null,"ev":{"event_id":"ord_order_01TEST:invoiced","type":"order.invoiced","amount":"4.995","name":"سيدرا"}}', "utf8")
const PY_SIGNING_STRING = "POST\n/api/method/sedra_erp.api.apply_event\nsb0123abcd\n1800000000\nnonce-0123456789abcdef\n13bb877e9ea9cc025f08aaac557b8928320892c54e0829d583d231fb435f3c55"
const PY_SIGNATURE = "ec1d0dc6b993ba4051a02c280025e8a7ee812c255dff87a3b1b78c9ad27ff388"
const PY_PING_SIGNATURE = "70d174e3b2cac091a68f4aa23278e241b673df4694c734ec51d4de23c48f04ad"

const cfg = { url: "http://gw.test", keyId: "core-1", secret: SECRET, timeoutMs: 1000 }

describe("ERP gateway signing (byte for byte with the Python gateway)", () => {
  it("builds the same signing string", () => {
    expect(signingString("POST", APPLY_EVENT_PATH, "sb0123abcd", "1800000000", "nonce-0123456789abcdef", BODY)).toBe(PY_SIGNING_STRING)
  })
  it("produces the same hex HMAC-SHA256", () => {
    expect(signRequest(SECRET, "POST", APPLY_EVENT_PATH, "sb0123abcd", "1800000000", "nonce-0123456789abcdef", BODY)).toBe(PY_SIGNATURE)
    expect(signRequest(SECRET, "GET", "/api/method/ping", "sb0123abcd", "1800000000", "n2", Buffer.alloc(0))).toBe(PY_PING_SIGNATURE)
  })
  it("signs unix seconds and binds the business", () => {
    const h = signedHeaders(cfg, "POST", APPLY_EVENT_PATH, "sb0123abcd", BODY, 1_800_000_000_999, "nonce-0123456789abcdef")
    expect(h).toEqual({ "X-Sedra-Key-Id": "core-1", "X-Sedra-Timestamp": "1800000000", "X-Sedra-Nonce": "nonce-0123456789abcdef", "X-Sedra-Business": "sb0123abcd", "X-Sedra-Signature": PY_SIGNATURE })
    expect(signedHeaders(cfg, "POST", APPLY_EVENT_PATH, "sb9999abcd", BODY, 1_800_000_000_000, "nonce-0123456789abcdef")["X-Sedra-Signature"]).not.toBe(PY_SIGNATURE)
  })
  it("uses crypto-random nonces within the gateway's 64 characters", () => {
    const a = newNonce(), b = newNonce()
    expect(a).toMatch(/^[0-9a-f]{32}$/)
    expect(a).not.toBe(b)
  })
  it("sends the adapter envelope {company, ev}", () => {
    expect(JSON.parse(applyEventBody(null, { type: "order.invoiced", event_id: "e" }).toString("utf8"))).toEqual({ company: null, ev: { type: "order.invoiced", event_id: "e" } })
  })
})

describe("ERP gateway configuration", () => {
  it("is null unless all three variables are set", () => {
    expect(erpGatewayConfig({})).toBeNull()
    expect(erpGatewayConfig({ SEDRA_ERP_GATEWAY_URL: "http://x", SEDRA_ERP_KEY_ID: "k" })).toBeNull()
    expect(erpGatewayConfig({ SEDRA_ERP_GATEWAY_URL: "ftp://x", SEDRA_ERP_KEY_ID: "k", SEDRA_ERP_SIGNING_SECRET: "s" })).toBeNull()
    expect(erpGatewayConfig({ SEDRA_ERP_GATEWAY_URL: "http://x/", SEDRA_ERP_KEY_ID: "k", SEDRA_ERP_SIGNING_SECRET: "s" })).toMatchObject({ url: "http://x", keyId: "k" })
  })
})

describe("ERP outcome classification", () => {
  it.each([
    [200, { message: "ACC-SINV-2026-00001" }, "applied"],
    [200, {}, "retryable"],
    [500, null, "retryable"],
    [502, { error: "upstream" }, "retryable"],
    [503, null, "retryable"],
    [429, null, "retryable"],
    [408, null, "retryable"],
    [403, { error: "forbidden" }, "not_provisioned"],
    [403, { exc_type: "PermissionError" }, "permanent"],
    [401, { error: "unauthorized" }, "permanent"],
    [404, { error: "not found" }, "permanent"],
    [413, { error: "too large" }, "permanent"],
    [417, { exc_type: "ValidationError", exception: "secret detail" }, "permanent"],
  ])("%s %j -> %s", (status, body, kind) => {
    expect(classifyResponse(status as number, body).kind).toBe(kind)
  })
  it("keeps only the exception class, never its message", () => {
    const o = classifyResponse(417, { exc_type: "ValidationError", exception: "Customer Jane Doe 3333" }) as any
    expect(o.reason).toBe("http_417:ValidationError")
    expect(JSON.stringify(o)).not.toContain("Jane")
    expect((classifyResponse(400, { exc_type: "bad type <script>" }) as any).reason).toBe("http_400")
  })
})

describe("sendSigned", () => {
  const ok = (status: number, body: string) => async () => ({ status, text: async () => body })
  it("returns applied with the document name and sends the signed body", async () => {
    const seen: any[] = []
    const out = await sendSigned(cfg, "POST", APPLY_EVENT_PATH, "sb0123abcd", BODY, {
      nowMs: 1_800_000_000_000, nonce: "nonce-0123456789abcdef",
      fetchImpl: async (url, init) => { seen.push({ url, init }); return { status: 200, text: async () => '{"message":"SINV-1"}' } },
    })
    expect(out).toEqual({ kind: "applied", document: "SINV-1", status: 200 })
    expect(seen[0].url).toBe("http://gw.test" + APPLY_EVENT_PATH)
    expect(seen[0].init.headers["X-Sedra-Signature"]).toBe(PY_SIGNATURE)
    expect(seen[0].init.body.equals(BODY)).toBe(true)
    expect(seen[0].init.redirect).toBe("manual")
  })
  it("classifies network errors and timeouts as retryable", async () => {
    const net = await sendSigned(cfg, "POST", APPLY_EVENT_PATH, "sb0123abcd", BODY, { fetchImpl: async () => { throw new TypeError("fetch failed") } })
    expect(net).toEqual({ kind: "retryable", reason: "network", status: null })
    const to = await sendSigned(cfg, "POST", APPLY_EVENT_PATH, "sb0123abcd", BODY, { fetchImpl: async () => { const e = new Error("t"); e.name = "TimeoutError"; throw e } })
    expect(to).toEqual({ kind: "retryable", reason: "timeout", status: null })
  })
  it("treats a redirect as permanent (never followed) and a non-JSON 5xx as retryable", async () => {
    expect((await sendSigned(cfg, "POST", APPLY_EVENT_PATH, "sb0123abcd", BODY, { fetchImpl: ok(307, "") })).kind).toBe("permanent")
    expect((await sendSigned(cfg, "POST", APPLY_EVENT_PATH, "sb0123abcd", BODY, { fetchImpl: ok(502, "<html>") })).kind).toBe("retryable")
  })
  it("refuses what the gateway would refuse, without calling it", async () => {
    const never = async () => { throw new Error("must not be called") }
    expect(await sendSigned(cfg, "POST", APPLY_EVENT_PATH, "SB-UPPER", BODY, { fetchImpl: never })).toEqual({ kind: "permanent", reason: "invalid_business_id", status: null })
    expect(await sendSigned(cfg, "POST", APPLY_EVENT_PATH, "sb0123abcd", Buffer.alloc(ERP_MAX_BODY_BYTES + 1), { fetchImpl: never })).toEqual({ kind: "permanent", reason: "body_too_large", status: null })
    expect(await sendSigned(cfg, "POST", APPLY_EVENT_PATH, "sb0123abcd", BODY, { fetchImpl: never, nonce: "x".repeat(65) })).toEqual({ kind: "permanent", reason: "invalid_nonce", status: null })
  })
  it("never puts the secret in an outcome", async () => {
    const out = await sendSigned(cfg, "POST", APPLY_EVENT_PATH, "sb0123abcd", BODY, { fetchImpl: ok(401, '{"error":"unauthorized"}') })
    expect(JSON.stringify(out)).not.toContain(SECRET)
  })
})
