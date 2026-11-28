import { appRoute } from "../_route"
import { beforeFrom, limitOf, nextTimeCursor } from "../../../../lib/foulad/paging"
import { APP_ACCESS_MODULE } from "../../../../modules/app-access"

/** GET /sedra/app/notifications?unread=1&limit=&cursor= — my notification inbox, newest first. */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const q = req.query as Record<string, string | undefined>
  const limit = limitOf(q, 30)
  const filters: any = { user_id: ctx!.actor.id }
  if (q.unread === "1") filters.read_at = null
  const before = beforeFrom(q)
  if (before) filters.created_at = { $lt: before }
  const access = (req.scope as any).resolve(APP_ACCESS_MODULE)
  const rows = await access.listAppNotifications(filters, { take: limit + 1, order: { created_at: "DESC" } })
  const [, unread] = await access.listAndCountAppNotifications({ user_id: ctx!.actor.id, read_at: null }, { take: 1 })
  return {
    notifications: rows.slice(0, limit).map((n: any) => ({ id: n.id, type: n.type, title: n.title, body: n.body, data: n.data, tenant_id: n.tenant_id, created_at: n.created_at, read_at: n.read_at })),
    unread_count: unread,
    next_cursor: nextTimeCursor(rows, limit),
  }
})
