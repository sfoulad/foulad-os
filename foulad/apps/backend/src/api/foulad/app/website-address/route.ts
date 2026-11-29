import { appRoute } from "../_route"
import { checkAddress } from "../../../../lib/foulad/website-address"
import { tenantFor } from "../../../../lib/foulad/tenant-access"

/** GET /sedra/app/website-address?address=…&tenant=… — is this sedra.one address valid and free (signed-in users). */
export const GET = appRoute({ limit: 60 }, async (req, _b, ctx) => {
  const q = req.query as any
  const t = q.tenant ? await tenantFor(req.scope, ctx!.actor, String(q.tenant)) : null
  return checkAddress(req.scope, String(q.address ?? ""), t?.id)
})
