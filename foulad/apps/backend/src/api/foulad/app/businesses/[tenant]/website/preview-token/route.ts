import { appRoute } from "../../../../_route"
import { tenantFor } from "../../../../../../../lib/foulad/tenant-access"
import { createPreviewToken } from "../../../../../../../lib/foulad/website"

/** POST …/website/preview-token — a 24-hour token to view the draft on the storefront (manager). */
export const POST = appRoute({ limit: 30 }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "manager")
  return createPreviewToken(req.scope, t.id)
})
