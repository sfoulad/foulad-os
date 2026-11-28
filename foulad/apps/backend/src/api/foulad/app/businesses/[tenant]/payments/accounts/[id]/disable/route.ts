import { appRoute } from "../../../../../../_route"
import { tenantFor } from "../../../../../../../../../lib/foulad/tenant-access"
import { audit } from "../../../../../../../../../lib/foulad/admin-audit"
import { setEnabled } from "../../../../../../../../../lib/foulad/merchant-payments"

/** POST …/payments/accounts/:id/disable — stop offering this gateway (owner). Audited. */
export const POST = appRoute({ limit: 30 }, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  const actor = `${ctx!.actor.type}:${ctx!.actor.id}`
  const r: any = { account: await setEnabled(req.scope, t.id, req.params.id, actor, false) }
  await audit(req.scope, ctx!.actor, t.id, "payments.accounts.disable", "sensitive", { id: req.params.id }, { status: r.account?.status ?? (r.removed ? "removed" : null), verified: r.verified })
  return r
})
