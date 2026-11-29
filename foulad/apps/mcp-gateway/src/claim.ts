/**
 * Single-use claim of an authorization request. KV cannot make "read then delete" atomic, so two concurrent submits
 * of one consent form could both pass; one Durable Object per authorization state id serializes them: the first
 * claim wins, every later one gets 409. The record removes itself after 20 minutes (the state's lifetime).
 */
export class AuthzClaim {
  constructor(private state: DurableObjectState) {}
  async fetch(request: Request): Promise<Response> {
    // Release: nothing was created (Core refused or was unreachable), so the person may correct and retry.
    if (request.method === "DELETE") { await this.state.storage.deleteAll(); return new Response("released") }
    if (await this.state.storage.get("claimed")) return new Response("already claimed", { status: 409 })
    await this.state.storage.put("claimed", Date.now())
    await this.state.storage.setAlarm(Date.now() + 1200_000)
    return new Response("claimed")
  }
  async alarm() {
    await this.state.storage.deleteAll()
  }
}

/** True when this request is the first to claim authorization state `s`. */
export async function claimAuthorization(ns: DurableObjectNamespace, s: string) {
  const r = await ns.get(ns.idFromName(`authz:${s}`)).fetch("https://claim/")
  return r.status === 200
}
export async function releaseAuthorization(ns: DurableObjectNamespace, s: string) {
  await ns.get(ns.idFromName(`authz:${s}`)).fetch("https://claim/", { method: "DELETE" })
}
