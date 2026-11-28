import { appRoute } from "../../../../_route"
import { businessCustomers } from "../../../../../../../lib/foulad/customers"
import { resolveTenant } from "../../../../../../../lib/foulad/pipeline"
import { FouladError } from "../../../../../../../lib/foulad/errors"

/** GET /sedra/app/admin/tenants/{id}/customers?q&limit&cursor — that business's customer relationships (super admin). */
export const GET = appRoute({ superAdmin: true }, async (req, _b, ctx) => {
  const t = await resolveTenant(req.scope, String(req.params.id))
  if (!t) throw new FouladError("not_found", "Business not found")
  return { tenant_id: t.id, ...(await businessCustomers(req.scope, ctx!.actor, t.id, req.query as any)) }
})
