import { appRoute } from "../_route"
import { beforeFrom, limitOf, nextTimeCursor } from "../../../../lib/foulad/paging"
import { inboxItems, listFilters } from "../../../../lib/foulad/notification-inbox"
import { inboxVisibilityFilter, mayReadTenantInbox } from "../../../../lib/foulad/notification-scope"
import { seesTestBusinesses, testTenantIds } from "../../../../lib/foulad/qa-visibility"
import { APP_ACCESS_MODULE } from "../../../../modules/app-access"

/**
 * GET /sedra/app/notifications?unread=1&requires_action=1&tenant_id=&specialist=&limit=&cursor= — my notification
 * inbox, newest first. tenant_id=account and specialist=general select account-level and Sedra's own notifications.
 * Tenant isolation (notification-scope.ts): only rows of businesses where the caller holds a membership NOW, their
 * account-level rows and, for a platform administrator outside Merchant View, platform notifications. A business the
 * caller is not a member of yields an empty page (fail closed).
 * unread_count follows the list's business and specialist selection (a business's badge counts that business only);
 * unread_count_all counts everything the caller may see.
 */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const actor = ctx!.actor
  const q = req.query as Record<string, string | undefined>
  const limit = limitOf(q, 30)
  const filters: any = listFilters(actor.id, q)
  const access = (req.scope as any).resolve(APP_ACCESS_MODULE)
  const hide = (await seesTestBusinesses(req.scope, actor)) ? [] : await testTenantIds(req.scope)
  // Every query below carries these conditions: the caller's own rows, visible businesses only, no hidden test rows.
  const guard: any[] = [inboxVisibilityFilter(actor), ...(hide.length ? [{ $or: [{ tenant_id: null }, { tenant_id: { $nin: hide } }] }] : [])]
  const count = async (extra: Record<string, any>) => (await access.listAndCountAppNotifications({ user_id: actor.id, read_at: null, ...extra, $and: guard }, { take: 1 }))[1] as number
  const unreadAll = await count({})
  const requested = "tenant_id" in filters ? filters.tenant_id : undefined
  if (requested !== undefined && (!mayReadTenantInbox(actor, requested) || (typeof requested === "string" && hide.includes(requested)))) {
    return { notifications: [], unread_count: 0, unread_count_all: unreadAll, next_cursor: null }
  }
  const before = beforeFrom(q)
  if (before) filters.created_at = { $lt: before }
  const rows = await access.listAppNotifications({ ...filters, $and: guard }, { take: limit + 1, order: { created_at: "DESC" } })
  // Same business and specialist selection as the list; unread and requires_action filters do not narrow the count.
  const scoped = "tenant_id" in filters || "specialist" in filters
  const unread = scoped ? await count({ ...("tenant_id" in filters ? { tenant_id: filters.tenant_id } : {}), ...("specialist" in filters ? { specialist: filters.specialist } : {}) }) : unreadAll
  return {
    notifications: await inboxItems(req.scope as any, rows.slice(0, limit)),
    unread_count: unread,
    unread_count_all: unreadAll,
    next_cursor: nextTimeCursor(rows, limit),
  }
})
