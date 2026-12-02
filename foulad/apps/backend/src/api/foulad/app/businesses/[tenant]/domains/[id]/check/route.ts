import { appRoute } from "../../../../../_route"
import { assertNotVendorSeat, tenantFor } from "../../../../../../../../lib/foulad/tenant-access"
import { checkDomain } from "../../../../../../../../lib/foulad/website"

/** POST …/domains/:id/check — re-check DNS ownership and HTTPS (members). */
export const POST = appRoute({ limit: 30 }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "viewer")
  assertNotVendorSeat(ctx!.actor, t.id)
  const r: any = await checkDomain(req.scope, t.id, req.params.id)
  return r.domain ? { ...r, domain: { ...r.domain, verification_token: undefined } } : { domain: { ...r, verification_token: undefined } }
})
