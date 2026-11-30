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

/** Runs work after the response (ctx.waitUntil in the Worker); awaited inline when no context is given (tests). */
type Later = { waitUntil(p: Promise<unknown>): void } | undefined
const RELEASE_TIMEOUT_MS = 5000

export async function withGrantGuard(request: Request, env: Env, run: () => Promise<Response>, ctx?: Later): Promise<Response> {
  if (request.method !== "POST" || new URL(request.url).pathname !== "/token") return run()
  const refs = grantRefs(await request.clone().formData().catch(() => null))
  if (!refs.length) return run()
  const key = (r: { userId: string; grantId: string }) => `grant:${r.userId}:${r.grantId}`
  const before = await Promise.all(refs.map(async (r) => !!(await env.OAUTH_KV.get(key(r)))))
  const res = await run()
  // Never delays the token response: checked and released after it is sent.
  const after = (async () => {
    for (const [i, r] of refs.entries()) {
      if (!before[i] || (await env.OAUTH_KV.get(key(r)))) continue
      await releaseConnection(env, r.userId)
    }
  })()
  if (ctx) ctx.waitUntil(after)
  else await after
  return res
}

/**
 * Asks Core to release connection `id` (5 s timeout). Never throws; the outcome is logged with a random reference
 * and the connection id (never a credential or signature), so a failed release can be found and finished by hand.
 */
export async function releaseConnection(env: Env, id: string) {
  const headers = await signedReleaseHeaders(id, env.MCP_GATEWAY_SHARED_SECRET)
  if (!headers) return false
  const ref = crypto.randomUUID()
  try {
    const r = await fetch(`${env.FOULAD_API_URL.replace(/\/$/, "")}/sedra/agent/connect/release`, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "sedra-mcp-gateway/0.5", ...headers },
      body: JSON.stringify({ id }),
      signal: AbortSignal.timeout(RELEASE_TIMEOUT_MS),
    })
    await r.body?.cancel().catch(() => undefined)
    console.log(JSON.stringify({ event: r.ok ? "mcp_grant_revoked_released" : "mcp_grant_release_failed", ref, connection_id: id, status: r.status }))
    return r.ok
  } catch (e: any) {
    console.log(JSON.stringify({ event: "mcp_grant_release_failed", ref, connection_id: id, error: e?.name === "TimeoutError" ? "timeout" : String(e?.name ?? "error") }))
    return false
  }
}
