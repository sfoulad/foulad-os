import { z } from "zod"
import { appRoute } from "../../../../../_route"
import { audit } from "../../../../../../../../lib/foulad/admin-audit"
import { adminDisableAccount } from "../../../../../../../../lib/foulad/merchant-payments"

/** POST /sedra/app/admin/payments/accounts/:id/disable — super admin: disables a merchant payment account (never blocked; idempotent). Body { confirmed: true, reason }. Audited. */
export const POST = appRoute({ superAdmin: true, limit: 20, body: z.object({ confirmed: z.literal(true), reason: z.string().min(3).max(500) }).strict() }, async (req, b, ctx) => {
  // Switching off is never blocked by the live gates.
  const r = await adminDisableAccount(req.scope, req.params.id, `${ctx!.actor.type}:${ctx!.actor.id}`, b.reason)
  const changed = !(r as any).already_enabled && !(r as any).already_disabled
  if (changed) await audit(req.scope, ctx!.actor, r.tenant_id, "payments.live_account.disable", "sensitive", { id: req.params.id, reason: b.reason }, { status: r.account?.status, mode: r.account?.mode })
  return { account: r.account, changed }
})
