import { inboxVisibilitySql } from "../../../../../lib/foulad/notification-scope"
import { appRoute } from "../../_route"
import { MarkBody, markNotifications } from "../../../../../lib/foulad/notification-inbox"

/**
 * POST /sedra/app/notifications/unread { ids?: string[], all?: true, tenant_id?, specialist?, before? } — mark my
 * notifications as unread again. Same body and scoping as /read.
 */
export const POST = appRoute({ limit: 60, body: MarkBody }, async (req, b, ctx) => ({ marked_unread: await markNotifications(req.scope as any, ctx!.actor.id, b, false, inboxVisibilitySql(ctx!.actor)) }))
