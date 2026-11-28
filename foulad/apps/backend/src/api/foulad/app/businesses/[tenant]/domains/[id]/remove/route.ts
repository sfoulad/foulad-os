import { appRoute } from "../../../../../_route"
import { tenantFor } from "../../../../../../../../lib/foulad/tenant-access"
import { removeDomain } from "../../../../../../../../lib/foulad/website"
import { audit } from "../../../../../../../../lib/foulad/admin-audit"

/** POST …/domains/:id/remove — stop using this domain (owner). */
export const POST = appRoute({ limit: 30 }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  const r: any = await removeDomain(req.scope, t.id, req.params.id)
  await audit(req.scope, ctx!.actor, t.id, "domains.remove", "write", { id: req.params.id }, { ok: true })
  return r.domain ? { ...r, domain: { ...r.domain, verification_token: undefined } } : { domain: { ...r, verification_token: undefined } }
})
