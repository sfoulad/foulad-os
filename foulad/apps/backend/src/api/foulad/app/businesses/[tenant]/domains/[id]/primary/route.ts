import { appRoute } from "../../../../../_route"
import { tenantFor } from "../../../../../../../../lib/foulad/tenant-access"
import { setPrimary } from "../../../../../../../../lib/foulad/website"
import { audit } from "../../../../../../../../lib/foulad/admin-audit"

/** POST …/domains/:id/primary — make this the primary domain (owner). */
export const POST = appRoute({ limit: 30 }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  const r: any = await setPrimary(req.scope, t.id, req.params.id)
  await audit(req.scope, ctx!.actor, t.id, "domains.primary", "write", { id: req.params.id }, { ok: true })
  return r.domain ? { ...r, domain: { ...r.domain, verification_token: undefined } } : { domain: { ...r, verification_token: undefined } }
})
