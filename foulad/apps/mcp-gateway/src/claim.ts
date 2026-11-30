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
export class AuthzClaim {
  constructor(private state: DurableObjectState) {}
  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname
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
    await this.state.storage.setAlarm(Date.now() + 1200_000)
    return new Response("claimed")
  }
  async alarm() {
    await this.state.storage.deleteAll()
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
