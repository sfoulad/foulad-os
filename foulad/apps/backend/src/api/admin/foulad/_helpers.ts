import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import { actorFromUser } from "../../../lib/foulad/actor"
import { FouladError } from "../../../lib/foulad/errors"

export async function adminActor(req: AuthenticatedMedusaRequest) {
  if (req.auth_context?.actor_type !== "user") throw new FouladError("unauthenticated", "Admin user session required")
  return actorFromUser(req.scope, req.auth_context.actor_id)
}

export function requirePlatformAdmin(actor: { platformAdmin: boolean }) {
  if (!actor.platformAdmin) throw new FouladError("forbidden", "Platform administrator role required")
}
