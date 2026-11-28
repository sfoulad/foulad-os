import { z } from "zod"
import { appRoute } from "../../../../_route"
import { tenantFor } from "../../../../../../../lib/foulad/tenant-access"
import { setModule } from "../../../../../../../lib/foulad/business-modules"
import { audit } from "../../../../../../../lib/foulad/admin-audit"

/**
 * POST /sedra/app/businesses/:tenant/modules/:module { enabled, config? } — owner or platform admin.
 * Enabling checks availability, entitlement and required modules; disabling keeps all records. Audited.
 */
export const POST = appRoute(
  { limit: 30, body: z.object({ enabled: z.boolean(), config: z.record(z.string(), z.unknown()).optional() }).strict() },
  async (req, b, ctx) => {
    const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
    const r = await setModule(req.scope, ctx!.actor, t.id, req.params.module, b.enabled, b.config)
    await audit(req.scope, ctx!.actor, t.id, "business.modules.set", "sensitive", { module: req.params.module, ...b }, r)
    return r
  }
)
