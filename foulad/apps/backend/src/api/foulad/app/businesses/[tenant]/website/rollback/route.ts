import { z } from "zod"
import { appRoute } from "../../../../_route"
import { tenantFor } from "../../../../../../../lib/foulad/tenant-access"
import { rollback } from "../../../../../../../lib/foulad/website"
import { audit } from "../../../../../../../lib/foulad/admin-audit"

/** POST …/website/rollback { version } — republish an earlier version as a new version (owner). Audited. */
export const POST = appRoute({ limit: 20, body: z.object({ version: z.number().int().min(1) }).strict() }, async (req, b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  const r = await rollback(req.scope, t.id, b.version, `${ctx!.actor.type}:${ctx!.actor.id}`)
  await audit(req.scope, ctx!.actor, t.id, "website.rollback", "sensitive", b, { version: r.version })
  return { published_version: r.version, restored_from: b.version }
})
