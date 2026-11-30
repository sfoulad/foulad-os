import { appRoute } from "../_route"
import { beforeFrom, limitOf, nextTimeCursor } from "../../../../lib/foulad/paging"
import { inboxItems, listFilters } from "../../../../lib/foulad/notification-inbox"
import { APP_ACCESS_MODULE } from "../../../../modules/app-access"

/**
 * GET /sedra/app/notifications?unread=1&requires_action=1&tenant_id=&specialist=&limit=&cursor= — my notification
 * inbox, newest first. tenant_id=account and specialist=general select account-level and Sedra's own notifications.
 */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const q = req.query as Record<string, string | undefined>
  const limit = limitOf(q, 30)
  const filters: any = listFilters(ctx!.actor.id, q)
  const before = beforeFrom(q)
  if (before) filters.created_at = { $lt: before }
  const access = (req.scope as any).resolve(APP_ACCESS_MODULE)
  const rows = await access.listAppNotifications(filters, { take: limit + 1, order: { created_at: "DESC" } })
  const [, unread] = await access.listAndCountAppNotifications({ user_id: ctx!.actor.id, read_at: null }, { take: 1 })
  return {
    notifications: await inboxItems(req.scope as any, rows.slice(0, limit)),
    unread_count: unread,
    next_cursor: nextTimeCursor(rows, limit),
  }
})
