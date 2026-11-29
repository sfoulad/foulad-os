import { clientIp, gatewayIpSignature, verifiedGatewayCimd, verifiedGatewayIp, GATEWAY_IP_HEADER, GATEWAY_IP_SIG_HEADER, GATEWAY_IP_TS_HEADER } from "../client-ip"

const SECRET = "s".repeat(40)
const signed = (ip: string, ts = Math.floor(Date.now() / 1000), secret = SECRET) => ({
  [GATEWAY_IP_HEADER]: ip, [GATEWAY_IP_TS_HEADER]: String(ts), [GATEWAY_IP_SIG_HEADER]: gatewayIpSignature(secret, ip, String(ts)),
})

describe("clientIp: rate-limit identity that the open internet cannot choose", () => {
  it("ignores cf-connecting-ip and the left-most x-forwarded-for sent by the caller", () => {
    const req = { headers: { "cf-connecting-ip": "1.1.1.1", "x-forwarded-for": "9.9.9.9, 203.0.113.7" }, ip: "10.0.0.1" }
    expect(clientIp(req, {})).toBe("203.0.113.7")
  })
  it("uses Railway's x-real-ip first among proxy headers", () => {
    expect(clientIp({ headers: { "x-real-ip": "198.51.100.4", "x-forwarded-for": "9.9.9.9" } }, {})).toBe("198.51.100.4")
    expect(clientIp({ headers: { "x-real-ip": "198.51.100.4" }, ip: "10.0.0.1" }, { SEDRA_TRUSTED_IP_HEADER: "none" })).toBe("10.0.0.1")
    expect(clientIp({ headers: { "x-real-ip": "not an ip<script>" }, ip: "10.0.0.1" }, {})).toBe("10.0.0.1")
  })
  it("accepts the gateway's forwarded client IP only with a valid, fresh HMAC", () => {
    const env = { MCP_GATEWAY_SHARED_SECRET: SECRET }
    const base = { "x-real-ip": "104.16.0.1" }
    expect(clientIp({ headers: { ...base, ...signed("203.0.113.9") } }, env)).toBe("203.0.113.9")
    expect(clientIp({ headers: { ...base, ...signed("203.0.113.9", undefined, "x".repeat(40)) } }, env)).toBe("104.16.0.1")
    expect(clientIp({ headers: { ...base, ...signed("203.0.113.9", Math.floor(Date.now() / 1000) - 600) } }, env)).toBe("104.16.0.1")
    const forged = { ...signed("203.0.113.9"), [GATEWAY_IP_HEADER]: "203.0.113.10" }
    expect(clientIp({ headers: { ...base, ...forged } }, env)).toBe("104.16.0.1")
  })
  it("SEDRA_TRUSTED_IP_HEADER=none switches to the right-most x-forwarded-for entry", () => {
    const req = { headers: { "x-real-ip": "1.1.1.1", "x-forwarded-for": "9.9.9.9, 203.0.113.7" }, ip: "10.0.0.1" }
    expect(clientIp(req, { SEDRA_TRUSTED_IP_HEADER: "none" })).toBe("203.0.113.7")
  })
  it("accepts the gateway's CIMD attestation only with a valid, fresh HMAC for that client_id", () => {
    const id = "https://claude.ai/oauth/claude-code-client-metadata"
    const ts = String(Math.floor(Date.now() / 1000))
    const sig = (s = SECRET, value = id, t = ts) => require("crypto").createHmac("sha256", s).update(`cimd:${value}.${t}`).digest("base64url")
    const h = (o: Record<string, string> = {}) => ({ "x-sedra-client-cimd": encodeURIComponent(id), "x-sedra-client-cimd-ts": ts, "x-sedra-client-cimd-sig": sig(), ...o })
    expect(verifiedGatewayCimd(h(), SECRET)).toBe(id)
    expect(verifiedGatewayCimd(h(), "")).toBeNull()
    expect(verifiedGatewayCimd(h({ "x-sedra-client-cimd-sig": sig("x".repeat(40)) }), SECRET)).toBeNull()
    expect(verifiedGatewayCimd(h({ "x-sedra-client-cimd": encodeURIComponent("https://claude.ai/x") }), SECRET)).toBeNull()
    const old = String(Math.floor(Date.now() / 1000) - 600)
    expect(verifiedGatewayCimd(h({ "x-sedra-client-cimd-ts": old, "x-sedra-client-cimd-sig": sig(SECRET, id, old) }), SECRET)).toBeNull()
    // An IP signature can never pass as a CIMD attestation (domain-separated messages).
    const ipSig = gatewayIpSignature(SECRET, id, ts)
    expect(verifiedGatewayCimd(h({ "x-sedra-client-cimd-sig": ipSig }), SECRET)).toBeNull()
  })
  it("never trusts forwarded IPs while the shared secret is unset or short", () => {
    expect(verifiedGatewayIp(signed("203.0.113.9"), "")).toBeNull()
    expect(verifiedGatewayIp(signed("203.0.113.9", undefined, "short"), "short")).toBeNull()
    expect(clientIp({ headers: { "x-real-ip": "104.16.0.1", ...signed("203.0.113.9") } }, {})).toBe("104.16.0.1")
  })
})
