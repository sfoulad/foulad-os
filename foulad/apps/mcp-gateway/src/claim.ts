/**
 * Single-use claim of an authorization request. KV cannot make "read then delete" atomic, so two concurrent submits
 * of one consent form could both pass; one Durable Object per authorization state id serializes them: the first
 * claim wins, every later one gets 409. The record removes itself after 20 minutes (the state's lifetime).
 *
 * The same object also keeps the OUTCOME of the winning submit (the OAuth redirect, sealed, with the browser session
 * it belongs to) for a short time, so a repeated submit of the same form (double tap, browser re-submit) gets the
 * same redirect instead of "expired". Durable Object storage is strongly consistent, unlike KV (a KV miss can be
 * cached at the edge for up to 60 s), so a submit that arrives while the first is still running sees its result.
 * The outcome is never a second code: it is the first response, replayed only to the same browser session.
 */
import { releaseConnection } from "./release"
import type { Env } from "./index"

/** How long a grant marker lives: the refresh token lifetime (30 days) plus a day. */
const GRANT_MARKER_TTL_MS = 31 * 86400_000
/** When a grant check runs: after KV's eventual consistency (up to 60 s) has settled. */
export const GRANT_CHECK_DELAY_MS = 90_000
const GRANT_CHECK_RETRY_MS = 10 * 60_000
const GRANT_CHECK_ATTEMPTS = 3

/*
 * The same class also serves one object per OAuth grant this gateway issued (named grant:<userId>:<grantId>, see
 * grant-guard.ts): a marker written when the grant is issued, and a delayed check that releases the Sedra connection
 * once the grant is really gone from KV. It reads KV only with list (which never fills the per-key read cache) and
 * long after the library's writes.
 */
export class AuthzClaim {
  constructor(private state: DurableObjectState, private env?: Env) {}
  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname
    if (path === "/grant") {
      if (request.method === "PUT") {
        const ref = (await request.json().catch(() => null)) as { userId?: string; grantId?: string } | null
        if (!ref?.userId || !ref.grantId) return new Response("bad marker", { status: 400 })
        await this.state.storage.put("grant", { userId: ref.userId, grantId: ref.grantId })
        await this.schedule("expire_at", Date.now() + GRANT_MARKER_TTL_MS)
        return new Response("marked")
      }
      // Check later whether the grant is gone: only for a grant this gateway marked.
      if (request.method === "POST") {
        if (!(await this.state.storage.get("grant"))) return new Response("not marked", { status: 404 })
        await this.state.storage.put("check_attempts", 0)
        await this.schedule("check_at", Date.now() + GRANT_CHECK_DELAY_MS)
        return new Response("scheduled")
      }
      return Response.json({ marked: !!(await this.state.storage.get("grant")), check_at: (await this.state.storage.get("check_at")) ?? null })
    }
    // Release: nothing was created (Core refused or was unreachable), so the person may correct and retry.
    if (request.method === "DELETE") { await this.state.storage.deleteAll(); return new Response("released") }
    if (path === "/outcome") {
      const claimed = !!(await this.state.storage.get("claimed"))
      if (request.method === "PUT") {
        // Only the claim holder records an outcome, and only once (the first outcome is final).
        if (!claimed) return new Response("not claimed", { status: 409 })
        if (await this.state.storage.get("outcome")) return new Response("already recorded", { status: 409 })
        await this.state.storage.put("outcome", await request.text())
        return new Response("recorded")
      }
      return Response.json({ claimed, outcome: claimed ? ((await this.state.storage.get<string>("outcome")) ?? null) : null, exchanged: claimed && !!(await this.state.storage.get("exchanged")) })
    }
    // The client exchanged this authorization's code at the token endpoint: a repeat submit never gets the code again.
    if (path === "/exchanged" && request.method === "PUT") {
      if (!(await this.state.storage.get("claimed"))) return new Response("not claimed", { status: 409 })
      await this.state.storage.put("exchanged", Date.now())
      return new Response("recorded")
    }
    if (await this.state.storage.get("claimed")) return new Response("already claimed", { status: 409 })
    await this.state.storage.put("claimed", Date.now())
    await this.schedule("expire_at", Date.now() + 1200_000)
    return new Response("claimed")
  }

  /** Stores a due time and arms the single alarm for the earliest one. */
  private async schedule(key: "expire_at" | "check_at", at: number) {
    await this.state.storage.put(key, at)
    const times = [await this.state.storage.get<number>("expire_at"), await this.state.storage.get<number>("check_at")].filter((x): x is number => typeof x === "number")
    await this.state.storage.setAlarm(Math.min(...times))
  }

  async alarm() {
    const now = Date.now()
    const check = await this.state.storage.get<number>("check_at")
    if (check && check <= now) {
      await this.state.storage.delete("check_at")
      await this.checkGrant()
    }
    const expire = await this.state.storage.get<number>("expire_at")
    // Expired, or an object from before due times were stored: removed.
    if (!expire || expire <= now) { await this.state.storage.deleteAll(); return }
    const next = await this.state.storage.get<number>("check_at")
    await this.state.storage.setAlarm(next ? Math.min(next, expire) : expire)
  }

  /**
   * Releases the Sedra connection of this marked grant if the grant is gone from KV. Uncertain (KV list failed, no
   * secret, Core unreachable): nothing is released; Core is retried a few times.
   */
  async checkGrant() {
    const g = await this.state.storage.get<{ userId: string; grantId: string }>("grant")
    if (!g || !this.env) return
    const key = `grant:${g.userId}:${g.grantId}`
    let gone: boolean
    try {
      const l = await this.env.OAUTH_KV.list({ prefix: key })
      gone = !l.keys.some((k) => k.name === key)
    } catch {
      console.log(JSON.stringify({ event: "mcp_grant_check_uncertain", connection_id: g.userId }))
      return
    }
    if (!gone) return
    if (await releaseConnection(this.env, g.userId)) { await this.state.storage.deleteAll(); return }
    const attempts = ((await this.state.storage.get<number>("check_attempts")) ?? 0) + 1
    await this.state.storage.put("check_attempts", attempts)
    if (attempts < GRANT_CHECK_ATTEMPTS) await this.schedule("check_at", Date.now() + GRANT_CHECK_RETRY_MS)
  }
}

const stub = (ns: DurableObjectNamespace, s: string) => ns.get(ns.idFromName(`authz:${s}`))

/** True when this request is the first to claim authorization state `s`. */
export async function claimAuthorization(ns: DurableObjectNamespace, s: string) {
  const r = await stub(ns, s).fetch("https://claim/")
  return r.status === 200
}
export async function releaseAuthorization(ns: DurableObjectNamespace, s: string) {
  await stub(ns, s).fetch("https://claim/", { method: "DELETE" })
}
/** Records the outcome of the claimed authorization (an opaque, sealed string). */
export async function recordOutcome(ns: DurableObjectNamespace, s: string, sealed: string) {
  const r = await stub(ns, s).fetch("https://claim/outcome", { method: "PUT", body: sealed })
  return r.ok
}
/** Marks the authorization's code as exchanged (token endpoint). */
export async function markExchanged(ns: DurableObjectNamespace, s: string) {
  await stub(ns, s).fetch("https://claim/exchanged", { method: "PUT" })
}
/** Whether `s` is claimed, the outcome recorded for it so far (null while the first submit is still running), and
 * whether its code was exchanged. */
export async function readOutcome(ns: DurableObjectNamespace, s: string): Promise<{ claimed: boolean; outcome: string | null; exchanged: boolean } | null> {
  const r = await stub(ns, s).fetch("https://claim/outcome").catch(() => null)
  if (!r || !r.ok) return null
  const j: any = await r.json().catch(() => null)
  return j && typeof j.claimed === "boolean" ? { claimed: j.claimed, outcome: typeof j.outcome === "string" ? j.outcome : null, exchanged: j.exchanged === true } : null
}

const grantStub = (ns: DurableObjectNamespace, userId: string, grantId: string) => ns.get(ns.idFromName(`grant:${userId}:${grantId}`))
/** Marks a grant this gateway issued (strongly consistent; never KV). */
export async function markGrant(ns: DurableObjectNamespace, userId: string, grantId: string) {
  const r = await grantStub(ns, userId, grantId).fetch("https://claim/grant", { method: "PUT", body: JSON.stringify({ userId, grantId }) })
  return r.ok
}
/** Asks for a delayed check of a grant; only a marked grant is checked. */
export async function checkGrantLater(ns: DurableObjectNamespace, userId: string, grantId: string) {
  const r = await grantStub(ns, userId, grantId).fetch("https://claim/grant", { method: "POST" })
  return r.ok
}
