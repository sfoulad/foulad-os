import { OAUTH_TOKEN } from "./token-format"

type Limiter = { limit(o: { key: string }): Promise<{ success: boolean }> }

/**
 * Checked before an OAuth bearer token is looked up (a Durable Object request and possibly a KV read):
 *  - "malformed": not the exact shape of a token this gateway issues (token-format.ts). Refused with no lookup.
 *  - "limited": over BEARER_RATE_LIMITER, per caller IP and per connection. A flood of made-up tokens can neither
 *    use up the storage request budget from one address nor hammer one connection's object. The limit is generous:
 *    an assistant platform sends many people's requests from the same addresses.
 */
export async function bearerCheck(limiter: Limiter | undefined, request: Request | undefined, token: string): Promise<"ok" | "malformed" | "limited"> {
  const m = OAUTH_TOKEN.exec(token)
  if (!m) return "malformed"
  if (!limiter) return "ok"
  const ip = request?.headers.get("cf-connecting-ip") ?? "unknown"
  const [byIp, byConnection] = await Promise.all([limiter.limit({ key: `bearer:ip:${ip}` }), limiter.limit({ key: `bearer:conn:${m[1]}` })])
  return byIp.success && byConnection.success ? "ok" : "limited"
}
