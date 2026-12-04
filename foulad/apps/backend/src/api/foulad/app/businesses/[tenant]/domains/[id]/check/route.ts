import { appRoute } from "../../../../../_route"
import { assertNotVendorSeat, tenantFor } from "../../../../../../../../lib/foulad/tenant-access"
import { checkDomain } from "../../../../../../../../lib/foulad/website"
import { domainView } from "../../../../../../../../lib/foulad/domain-status"

/** POST …/domains/:id/check — re-check DNS ownership and the Cloudflare status now (members); also runs automatically every 10-15 minutes. */
export const POST = appRoute({ limit: 30 }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "viewer")
  assertNotVendorSeat(ctx!.actor, t.id)
  const r: any = await checkDomain(req.scope, t.id, req.params.id)
  return { ...r, domain: domainView(r.domain) }
})
