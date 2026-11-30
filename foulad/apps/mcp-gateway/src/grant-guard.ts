import { signedReleaseHeaders } from "./security"
import type { Env } from "./index"

/**
 * No orphaned Sedra credential. The OAuth grant is the only place a connection's credential is kept, and the OAuth
 * library can delete a grant on its own: a replayed authorization code (it revokes the grant, RFC 6749 4.1.2), a
 * client revoking its refresh token at the token endpoint, or an invalid_grant from tokenExchangeCallback. The library
 * has no hook for that, so the gateway checks around each token endpoint call: a grant named by the posted code or
 * token that existed before the call and is gone after it was revoked, and its Sedra connection (the grant's userId,
 * which is the connection id) is released in Core: POST /sedra/agent/connect/release, signed with
 * MCP_GATEWAY_SHARED_SECRET. Without the secret nothing is sent (local development).
 */
const REF = /^([A-Za-z0-9_-]{1,128}):([A-Za-z0-9_-]{1,128}):[A-Za-z0-9_-]+$/
export function grantRefs(form: FormData | null): { userId: string; grantId: string }[] {
  const out = new Map<string, { userId: string; grantId: string }>()
  for (const k of ["code", "refresh_token", "token"]) {
    const m = REF.exec(String(form?.get(k) ?? ""))
    if (m) out.set(`${m[1]}:${m[2]}`, { userId: m[1], grantId: m[2] })
  }
  return [...out.values()]
}

export async function withGrantGuard(request: Request, env: Env, run: () => Promise<Response>): Promise<Response> {
  if (request.method !== "POST" || new URL(request.url).pathname !== "/token") return run()
  const refs = grantRefs(await request.clone().formData().catch(() => null))
  if (!refs.length) return run()
  const key = (r: { userId: string; grantId: string }) => `grant:${r.userId}:${r.grantId}`
  const before = await Promise.all(refs.map(async (r) => !!(await env.OAUTH_KV.get(key(r)))))
  const res = await run()
  for (const [i, r] of refs.entries()) {
    if (!before[i] || (await env.OAUTH_KV.get(key(r)))) continue
    await releaseConnection(env, r.userId).catch(() => undefined)
  }
  return res
}

export async function releaseConnection(env: Env, id: string) {
  const headers = await signedReleaseHeaders(id, env.MCP_GATEWAY_SHARED_SECRET)
  if (!headers) return false
  const r = await fetch(`${env.FOULAD_API_URL.replace(/\/$/, "")}/sedra/agent/connect/release`, {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "sedra-mcp-gateway/0.5", ...headers },
    body: JSON.stringify({ id }),
  })
  await r.body?.cancel().catch(() => undefined)
  console.log(JSON.stringify({ event: "mcp_grant_revoked_released", status: r.status }))
  return r.ok
}
