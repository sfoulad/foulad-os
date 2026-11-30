import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { describeCapability, listEnabledCapabilities } from "../../../../lib/foulad/capabilities"
import { actorFromApiKey } from "../../../../lib/foulad/actor"
import { sendError } from "../../../../lib/foulad/http"

/** GET /foulad/agent/capabilities — protocol-neutral capability catalog for the caller. */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const actor = await actorFromApiKey(req.scope, req.headers.authorization)
    // "usable" = this credential can call it: has the scope, and it is not reserved for humans or platform admins.
    const caps = listEnabledCapabilities().map((c) => ({
      ...describeCapability(c),
      usable: (actor.scopes === "*" || (actor.scopes as string[]).includes(c.scope)) && !(c.humanOnly && actor.type !== "user") && !(c.platformOnly && !actor.platformAdmin),
    }))
    res.json({ actor: { id: actor.id, name: actor.name, scopes: actor.scopes, memberships: actor.memberships }, capabilities: caps })
  } catch (e) {
    sendError(res, e)
  }
}
