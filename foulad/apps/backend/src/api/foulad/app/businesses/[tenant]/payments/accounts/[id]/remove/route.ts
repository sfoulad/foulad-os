import { appRoute } from "../../../../../../_route"
import { tenantFor } from "../../../../../../../../../lib/foulad/tenant-access"
import { audit } from "../../../../../../../../../lib/foulad/admin-audit"
import { removeAccount } from "../../../../../../../../../lib/foulad/merchant-payments"

/** POST …/payments/accounts/:id/remove — erase the stored credentials and stop using the account (owner). Audited. */
export const POST = appRoute({ limit: 30 }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  const actor = `${ctx!.actor.type}:${ctx!.actor.id}`
  const r: any = await removeAccount(req.scope, t.id, req.params.id, actor)
  await audit(req.scope, ctx!.actor, t.id, "payments.accounts.remove", "sensitive", { id: req.params.id }, { status: r.account?.status ?? (r.removed ? "removed" : null), verified: r.verified })
  return r
})
