import { appRoute } from "../../../../../../_route"
import { tenantFor } from "../../../../../../../../../lib/foulad/tenant-access"
import { accountEvents } from "../../../../../../../../../lib/foulad/merchant-payments"

/** GET …/payments/accounts/:id/events — change history, never secret values (owner). */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  return { events: await accountEvents(req.scope, t.id, req.params.id) }
})
