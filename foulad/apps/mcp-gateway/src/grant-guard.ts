import { checkGrantLater, markGrant } from "./claim"
import type { Env } from "./index"
export { releaseConnection } from "./release"

/**
 * No orphaned Sedra credential. The OAuth grant is the only place a connection's credential is kept, and the OAuth
 * library can delete a grant on its own: a replayed authorization code (RFC 6749 4.1.2), a client revoking its refresh
 * token (RFC 7009), or an invalid_grant from tokenExchangeCallback. The library has no hook for that, so:
 *
 * 1. When this gateway issues a grant (complete() in authorize.ts), it marks it in a Durable Object
 *    (grant:<userId>:<grantId>; strongly consistent). Grants issued before the marker existed are never released.
 * 2. Around a /token call the guard reads NOTHING from KV. Workers KV caches a read in the location for 60 s, and a
 *    read made just after the library wrote a key can fetch the old value from central storage and keep it: the
 *    library's next request then sees a stale grant (after #88: the first refresh failed with "Invalid refresh
 *    token", and a revoked grant could stay visible). The guard only looks at the library's answer: a revocation
 *    (200) or invalid_grant names a grant that MAY be gone.
 * 3. For a marked grant, the object checks 90 s later, with a KV list (never cached per key), whether the grant is
 *    really gone, and only then releases its Sedra connection (POST /sedra/agent/connect/release, signed). A token
 *    naming another person's grant schedules nothing unless that grant is marked, and releases nothing while the
 *    grant exists. Uncertain: nothing is released.
 */
const REF = /^([A-Za-z0-9_-]{1,128}):([A-Za-z0-9_-]{1,128}):[A-Za-z0-9_-]+$/
export function grantRefs(form: FormData | URLSearchParams | null): { userId: string; grantId: string }[] {
  const out = new Map<string, { userId: string; grantId: string }>()
  for (const k of ["code", "refresh_token", "token"]) {
    const m = REF.exec(String(form?.get(k) ?? ""))
    if (m) out.set(`${m[1]}:${m[2]}`, { userId: m[1], grantId: m[2] })
  }
  return [...out.values()]
}

/** Marks the grant behind a just-issued authorization code (its redirect URL). Never throws. */
export async function grantIssued(env: Env, redirectTo: string) {
  try {
    const m = REF.exec(new URL(redirectTo).searchParams.get("code") ?? "")
    if (m) await markGrant(env.AUTHZ_CLAIM, m[1], m[2])
  } catch {
    console.log(JSON.stringify({ event: "mcp_grant_mark_failed" }))
  }
}

/** Runs work after the response (ctx.waitUntil in the Worker); awaited inline when no context is given (tests). */
type Later = { waitUntil(p: Promise<unknown>): void } | undefined

export async function withGrantGuard(request: Request, env: Env, run: () => Promise<Response>, ctx?: Later): Promise<Response> {
  if (request.method !== "POST" || new URL(request.url).pathname !== "/token") return run()
  const form = await request.clone().formData().catch(() => null)
  const refs = grantRefs(form)
  if (!refs.length) return run()
  const revocation = !form?.get("grant_type") && !!form?.get("token")
  const res = await run()
  const peek = res.status === 400 ? res.clone() : null
  // Never delays the token response, and never reads KV.
  const after = (async () => {
    const mayBeGone = (revocation && res.status === 200) || (peek ? (await peek.json().catch(() => null) as any)?.error === "invalid_grant" : false)
    if (!mayBeGone) return
    for (const r of refs) await checkGrantLater(env.AUTHZ_CLAIM, r.userId, r.grantId).catch(() => undefined)
  })()
  if (ctx) ctx.waitUntil(after)
  else await after
  return res
}
