import { clientIp, clientIpDetails, gatewayIpSignature, verifiedGatewayCimd, verifiedGatewayIp, GATEWAY_IP_HEADER, GATEWAY_IP_SIG_HEADER, GATEWAY_IP_TS_HEADER } from "../client-ip"

const SECRET = "s".repeat(40)
const signed = (ip: string, ts = Math.floor(Date.now() / 1000), secret = SECRET) => ({
  [GATEWAY_IP_HEADER]: ip, [GATEWAY_IP_TS_HEADER]: String(ts), [GATEWAY_IP_SIG_HEADER]: gatewayIpSignature(secret, ip, String(ts)),
})
// Behind the platform proxy: the client sent "9.9.9.9" (forged); the proxy appended the real peer, 203.0.113.7.
const PROXIED = { "x-forwarded-for": "9.9.9.9, 203.0.113.7" }

describe("clientIp: rate-limit identity that the open internet cannot choose", () => {
  it("default order: signed gateway IP, then right-most x-forwarded-for, then the socket", () => {
    expect(clientIpDetails({ headers: PROXIED, socket: { remoteAddress: "10.0.0.1" } }, {})).toEqual({ ip: "203.0.113.7", source: "x_forwarded_for_rightmost", trusted_header: null })
    expect(clientIpDetails({ headers: {}, socket: { remoteAddress: "10.0.0.1" } }, {})).toMatchObject({ ip: "10.0.0.1", source: "socket" })
  })
  it("a forged X-Real-IP is ignored unless SEDRA_TRUSTED_IP_HEADER=x-real-ip is explicitly set", () => {
    const req = { headers: { "x-real-ip": "1.1.1.1", ...PROXIED }, socket: { remoteAddress: "10.0.0.1" } }
    expect(clientIp(req, {})).toBe("203.0.113.7")
    expect(clientIp(req, { SEDRA_TRUSTED_IP_HEADER: "none" })).toBe("203.0.113.7")
    expect(clientIpDetails(req, { SEDRA_TRUSTED_IP_HEADER: "x-real-ip" })).toEqual({ ip: "1.1.1.1", source: "trusted_header", trusted_header: "x-real-ip" })
    expect(clientIp({ headers: { "x-real-ip": "not an ip<script>" }, socket: { remoteAddress: "10.0.0.1" } }, { SEDRA_TRUSTED_IP_HEADER: "x-real-ip" })).toBe("10.0.0.1")
  })
  it("a forged left-most X-Forwarded-For and cf-connecting-ip never choose the bucket", () => {
    const req = { headers: { "cf-connecting-ip": "1.1.1.1", "x-forwarded-for": "6.6.6.6, 7.7.7.7, 203.0.113.7" }, ip: "10.0.0.1" }
    expect(clientIp(req, {})).toBe("203.0.113.7")
    // Configuring a header any client always sets itself is refused.
    expect(clientIp(req, { SEDRA_TRUSTED_IP_HEADER: "cf-connecting-ip" })).toBe("203.0.113.7")
    expect(clientIp(req, { SEDRA_TRUSTED_IP_HEADER: "x-forwarded-for" })).toBe("203.0.113.7")
  })
  it("accepts the gateway's forwarded client IP only with a valid, fresh HMAC", () => {
    const env = { MCP_GATEWAY_SHARED_SECRET: SECRET }
    expect(clientIpDetails({ headers: { ...PROXIED, ...signed("198.51.100.9") } }, env)).toMatchObject({ ip: "198.51.100.9", source: "gateway_signed" })
    expect(clientIp({ headers: { ...PROXIED, ...signed("198.51.100.9", undefined, "x".repeat(40)) } }, env)).toBe("203.0.113.7")
    expect(clientIp({ headers: { ...PROXIED, ...signed("198.51.100.9", Math.floor(Date.now() / 1000) - 600) } }, env)).toBe("203.0.113.7")
    const forged = { ...signed("198.51.100.9"), [GATEWAY_IP_HEADER]: "198.51.100.10" }
    expect(clientIp({ headers: { ...PROXIED, ...forged } }, env)).toBe("203.0.113.7")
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
    expect(clientIp({ headers: { ...signed("198.51.100.9") }, socket: { remoteAddress: "10.0.0.1" } }, {})).toBe("10.0.0.1")
  })
})
