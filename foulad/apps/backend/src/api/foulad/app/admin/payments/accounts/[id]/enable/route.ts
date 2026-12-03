import { z } from "zod"
import { appRoute } from "../../../../../_route"
import { audit } from "../../../../../../../../lib/foulad/admin-audit"
import { adminEnableLiveAccount } from "../../../../../../../../lib/foulad/merchant-payments"

/** POST /sedra/app/admin/payments/accounts/:id/enable — super admin: enables a verified LIVE merchant payment account (allowlisted business, cap configured; idempotent). Body { confirmed: true, reason }. Audited. */
export const POST = appRoute({ superAdmin: true, limit: 20, body: z.object({ confirmed: z.literal(true), reason: z.string().min(3).max(500) }).strict() }, async (req, b, ctx) => {
  // D18: platform admin only. A verified live account is enabled here after the provider verified the business.
  const r = await adminEnableLiveAccount(req.scope, req.params.id, `${ctx!.actor.type}:${ctx!.actor.id}`, b.reason)
  const changed = !(r as any).already_enabled && !(r as any).already_disabled
  if (changed) await audit(req.scope, ctx!.actor, r.tenant_id, "payments.live_account.enable", "sensitive", { id: req.params.id, reason: b.reason }, { status: r.account?.status, mode: r.account?.mode })
  return { account: r.account, changed }
})
