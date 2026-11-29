import { z } from "zod"
import { appRoute } from "../../../../../../_route"
import { tenantFor } from "../../../../../../../../../lib/foulad/tenant-access"
import { vendorScopeIn } from "../../../../../../../../../lib/foulad/authz"
import { FouladError } from "../../../../../../../../../lib/foulad/errors"
import { audit } from "../../../../../../../../../lib/foulad/admin-audit"
import { setCredentials } from "../../../../../../../../../lib/foulad/app-store/installations"

const Body = z.object({ values: z.record(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), z.string().min(1).max(4000)) }).strict()

/**
 * POST /sedra/app/businesses/:tenant/apps/installations/:id/secrets { values: { field: secret } }
 * People only (owners): stores the business's secrets for an installed app, sealed with the platform secret key.
 * The response and the audit log carry field names and fingerprints only, never the values.
 */
export const POST = appRoute({ limit: 20, body: Body }, async (req, b: z.infer<typeof Body>, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  if (vendorScopeIn(ctx!.actor, t.id)) throw new FouladError("forbidden", "Marketplace vendor seats cannot manage apps")
  const r = await setCredentials(req.scope, ctx!.actor, t.id, req.params.id, b.values)
  await audit(req.scope, ctx!.actor, t.id, "apps.secrets.set", "sensitive", { installation_id: req.params.id, fields: Object.keys(b.values) }, { credentials: r.credentials })
  return r
})
