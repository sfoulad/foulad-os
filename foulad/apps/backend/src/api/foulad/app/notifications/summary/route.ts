import { inboxVisibilitySql } from "../../../../../lib/foulad/notification-scope"
import { appRoute } from "../../_route"
import { FouladError } from "../../../../../lib/foulad/errors"
import { seesTestBusinesses } from "../../../../../lib/foulad/qa-visibility"
import { inboxSummary, summaryTenantOf } from "../../../../../lib/foulad/notification-inbox"

/** GET /sedra/app/notifications/summary?group_by=specialist|tenant&tenant_id= — my unread and requires_action counts per group. */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const g = String((req.query as any).group_by ?? "specialist")
  if (g !== "specialist" && g !== "tenant") throw new FouladError("invalid_input", "group_by must be specialist or tenant")
  return inboxSummary(req.scope as any, ctx!.actor.id, g, { hideTest: !(await seesTestBusinesses(req.scope, ctx!.actor)), tenantId: summaryTenantOf(req.query as any), visible: inboxVisibilitySql(ctx!.actor) })
})
