import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { appRoute } from "../../_route"

/** GET /sedra/app/admin/notifications?days=7 — platform notification volume by type and push outcome. */
export const GET = appRoute({ superAdmin: true, limit: 60 }, async (req) => {
  const days = Math.min(Math.max(Number((req.query as any).days ?? 7) || 7, 1), 90)
  const { rows } = await (req.scope as any).resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(
    `select type, push_status, count(*)::int as count, count(read_at)::int as read
       from foulad_app_notification where deleted_at is null and created_at >= ? group by 1, 2 order by 1, 2`,
    [new Date(Date.now() - days * 864e5).toISOString()]
  )
  return { window_days: days, by_type_and_status: rows }
})
