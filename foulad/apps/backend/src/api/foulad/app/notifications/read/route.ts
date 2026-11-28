import { z } from "zod"
import { appRoute } from "../../_route"
import { APP_ACCESS_MODULE } from "../../../../../modules/app-access"

/** POST /sedra/app/notifications/read { ids?: string[], all?: true } — mark my notifications as read. */
export const POST = appRoute(
  { limit: 60, body: z.object({ ids: z.array(z.string()).max(200).optional(), all: z.boolean().optional() }).strict().refine((b) => b.all || b.ids?.length, { message: "ids or all is required" }) },
  async (req, b, ctx) => {
    const access = (req.scope as any).resolve(APP_ACCESS_MODULE)
    const filters: any = { user_id: ctx!.actor.id, read_at: null }
    if (!b.all) filters.id = b.ids
    const rows = await access.listAppNotifications(filters, { take: 1000 })
    const now = new Date()
    if (rows.length) await access.updateAppNotifications(rows.map((n: any) => ({ id: n.id, read_at: now })))
    return { marked_read: rows.length }
  }
)
