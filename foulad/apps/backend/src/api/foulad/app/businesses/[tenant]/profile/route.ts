import { z } from "zod"
import { appRoute } from "../../../_route"
import { tenantFor } from "../../../../../../lib/foulad/tenant-access"
import { INDUSTRIES } from "../../../../../../lib/foulad/business-modules"
import { TENANT_MODULE } from "../../../../../../modules/tenant"

/** POST /sedra/app/businesses/:tenant/profile { industry } — owner. Industry is descriptive and never gates features. */
export const POST = appRoute(
  { limit: 30, body: z.object({ industry: z.enum(INDUSTRIES).nullable() }).strict() },
  async (req, b, ctx) => {
    const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
    const u = await (req.scope as any).resolve(TENANT_MODULE).updateTenants({ id: t.id, industry: b.industry })
    return { tenant_id: t.id, industry: u.industry }
  }
)
