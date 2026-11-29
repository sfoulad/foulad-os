import crypto from "crypto"

/**
 * The caller's IP address for rate limits and abuse checks. One place, used by every limiter.
 *
 * api.sedra.one is served by Railway's edge (a direct CNAME, not proxied by Cloudflare), so headers a client sends
 * itself, such as cf-connecting-ip or the left-most x-forwarded-for entry, are NOT trusted: anyone could pick their
 * own rate-limit bucket. Order:
 * 1. The Sedra MCP gateway's forwarded client IP, only when it carries a valid HMAC made with
 *    MCP_GATEWAY_SHARED_SECRET (Railway and Worker secret) over "<ip>.<unix seconds>", at most 60 s old. Without it
 *    every sign-in that passes through the gateway would share the gateway's egress address.
 * 2. x-real-ip, which Railway's edge sets to the connecting client's address (header name configurable with
 *    SEDRA_TRUSTED_IP_HEADER; "none" disables it).
 * 3. The right-most x-forwarded-for entry (added by the nearest proxy), then the socket address.
 */
export const GATEWAY_IP_HEADER = "x-sedra-client-ip"
export const GATEWAY_IP_TS_HEADER = "x-sedra-client-ip-ts"
export const GATEWAY_IP_SIG_HEADER = "x-sedra-client-ip-sig"
const MAX_SKEW_S = 60

type Headers = Record<string, string | string[] | undefined>
type Req = { headers: Headers; ip?: string; socket?: { remoteAddress?: string } }

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[v.length - 1] : v)?.trim() || ""
const plausibleIp = (s: string) => /^[0-9a-fA-F:.]{2,45}$/.test(s)

export function gatewayIpSignature(secret: string, ip: string, ts: string) {
  return crypto.createHmac("sha256", secret).update(`${ip}.${ts}`).digest("base64url")
}

/** The client IP forwarded by the MCP gateway, or null when absent, unsigned, stale or forged. */
export function verifiedGatewayIp(headers: Headers, secret = process.env.MCP_GATEWAY_SHARED_SECRET ?? "", now = Date.now()) {
  if (secret.length < 32) return null
  const ip = one(headers[GATEWAY_IP_HEADER]), ts = one(headers[GATEWAY_IP_TS_HEADER]), sig = one(headers[GATEWAY_IP_SIG_HEADER])
  if (!ip || !ts || !sig || !plausibleIp(ip) || !/^\d{9,12}$/.test(ts)) return null
  if (Math.abs(now / 1000 - Number(ts)) > MAX_SKEW_S) return null
  const want = Buffer.from(gatewayIpSignature(secret, ip, ts)), got = Buffer.from(sig)
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null
  return ip
}

/**
 * The client_id the MCP gateway attests it resolved through a Client ID Metadata Document (x-sedra-client-cimd,
 * -ts, -sig: HMAC with MCP_GATEWAY_SHARED_SECRET over "cimd:<client_id>.<unix seconds>", at most 60 s old), or null.
 * Only such an attested client can be shown as verified; a direct API call cannot claim it.
 */
export function verifiedGatewayCimd(headers: Headers, secret = process.env.MCP_GATEWAY_SHARED_SECRET ?? "", now = Date.now()) {
  if (secret.length < 32) return null
  let id: string
  try { id = decodeURIComponent(one(headers["x-sedra-client-cimd"])) } catch { return null }
  const ts = one(headers["x-sedra-client-cimd-ts"]), sig = one(headers["x-sedra-client-cimd-sig"])
  if (!id || id.length > 200 || !/^\d{9,12}$/.test(ts) || !sig) return null
  if (Math.abs(now / 1000 - Number(ts)) > MAX_SKEW_S) return null
  const want = Buffer.from(crypto.createHmac("sha256", secret).update(`cimd:${id}.${ts}`).digest("base64url")), got = Buffer.from(sig)
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null
  return id
}

export function clientIp(req: Req, env: Record<string, string | undefined> = process.env): string {
  const fromGateway = verifiedGatewayIp(req.headers, env.MCP_GATEWAY_SHARED_SECRET ?? "")
  if (fromGateway) return fromGateway
  const trusted = (env.SEDRA_TRUSTED_IP_HEADER ?? "x-real-ip").toLowerCase()
  if (trusted !== "none") {
    const v = one(req.headers[trusted])
    if (v && plausibleIp(v)) return v
  }
  const xff = one(req.headers["x-forwarded-for"]).split(",").map((s) => s.trim()).filter(Boolean)
  const last = xff[xff.length - 1]
  if (last && plausibleIp(last)) return last
  return req.ip || req.socket?.remoteAddress || "unknown"
}
