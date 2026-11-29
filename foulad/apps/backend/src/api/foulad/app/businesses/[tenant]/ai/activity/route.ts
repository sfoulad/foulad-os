import { appRoute } from "../../../../_route"
import { tenantFor } from "../../../../../../../lib/foulad/tenant-access"
import { aiActivity } from "../../../../../../../lib/foulad/ai-connections"

/** GET …/ai/activity?limit — what connected AI assistants did in this business (managers). */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "manager")
  return { activity: await aiActivity(req.scope, t.id, Number((req.query as any).limit ?? 50) || 50) }
})
