import { z } from "zod"
import { appRoute } from "../../../_route"
import { tenantFor } from "../../../../../../lib/foulad/tenant-access"
import { addDomain, instructionsFor } from "../../../../../../lib/foulad/website"
import { audit } from "../../../../../../lib/foulad/admin-audit"
import { WEBSITE_MODULE } from "../../../../../../modules/website"

/** GET …/domains — this business's hostnames with DNS instructions and status (members). */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant)
  const rows = await (req.scope as any).resolve(WEBSITE_MODULE).listDomains({ tenant_id: t.id, status: { $ne: "removed" } }, { take: 50 })
  return { domains: rows.map((d: any) => ({ ...d, verification_token: undefined, instructions: instructionsFor(d) })) }
})

/** POST …/domains { hostname } — add a Sedra subdomain (name.sedra.one) or a custom domain (owner). Audited. */
export const POST = appRoute({ limit: 20, body: z.object({ hostname: z.string().min(4).max(253) }).strict() }, async (req, b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  const d = await addDomain(req.scope, t.id, b.hostname)
  await audit(req.scope, ctx!.actor, t.id, "domains.add", "write", b, { domain_id: d.id, status: d.status })
  return { domain: { ...d, verification_token: undefined }, instructions: instructionsFor(d) }
})
