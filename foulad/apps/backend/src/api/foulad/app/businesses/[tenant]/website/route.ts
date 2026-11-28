import { appRoute } from "../../../_route"
import { tenantFor } from "../../../../../../lib/foulad/tenant-access"
import { getSite, themeOf } from "../../../../../../lib/foulad/website"

/** GET /sedra/app/businesses/:tenant/website — theme, draft and published state (members). */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant)
  const s = await getSite(req.scope, t.id)
  return { website: { theme: themeOf(s.theme_id), draft: s.draft, published_version: s.published_version, published_at: s.published_at, has_unpublished_changes: JSON.stringify(s.draft) !== JSON.stringify(s.published) } }
})
