import { z } from "zod"
import { appRoute } from "../../../../../_route"
import { tenantFor } from "../../../../../../../../lib/foulad/tenant-access"
import { audit } from "../../../../../../../../lib/foulad/admin-audit"
import { updateAccount } from "../../../../../../../../lib/foulad/merchant-payments"

/** POST …/payments/accounts/:id { display_name?, config? } — update; sent secret fields replace stored ones, null removes a field. Credential changes require verification again (owner). */
export const POST = appRoute({ limit: 20, body: z.object({ display_name: z.string().min(1).max(80).nullable().optional(), config: z.record(z.string(), z.string().max(512).nullable()).optional() }).strict() }, async (req, b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  const account = await updateAccount(req.scope, t.id, req.params.id, `${ctx!.actor.type}:${ctx!.actor.id}`, b as any)
  await audit(req.scope, ctx!.actor, t.id, "payments.accounts.update", "sensitive", { id: req.params.id, fields: Object.keys(b.config ?? {}) }, { status: account.status })
  return { account }
})
