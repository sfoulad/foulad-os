import { z } from "zod"
import { appRoute } from "../../../../../_route"
import { MARKETPLACE_MODULE } from "../../../../../../../../modules/marketplace"
import { FouladError } from "../../../../../../../../lib/foulad/errors"
import { audit } from "../../../../../../../../lib/foulad/admin-audit"

/**
 * POST /sedra/app/admin/marketplace/vendor-orders/{id}/settle { reference, confirmed: true } — records a payout that has
 * ACTUALLY been made (bank or provider reference required). Disabled (403 payouts_not_enabled) unless SEDRA_PAYOUTS_ENABLED=1. Only payable shares can be settled. Nothing here moves money.
 */
export const POST = appRoute({ superAdmin: true, limit: 30, body: z.object({ reference: z.string().min(3).max(120), confirmed: z.literal(true) }).strict() }, async (req, b, ctx) => {
  // Owner decision (2026-11-29): payouts stay disabled until the gateway integrations and settlement architecture are verified.
  if (process.env.SEDRA_PAYOUTS_ENABLED !== "1") throw new FouladError("forbidden", "Vendor payouts are not enabled yet", { reason: "payouts_not_enabled" })
  const svc = (req.scope as any).resolve(MARKETPLACE_MODULE)
  const [v] = await svc.listVendorOrders({ id: req.params.id }, { take: 1 })
  if (!v) throw new FouladError("not_found", "Vendor order not found")
  const current = v.settlement_status ?? (v.status === "fulfilled" ? "payable" : v.status === "canceled" ? "reversed" : "pending")
  if (current !== "payable") throw new FouladError("conflict", `Only payable shares can be settled (this one is ${current})`, { reason: "invalid_state", settlement_status: current })
  const u = await svc.updateVendorOrders({ id: v.id, settlement_status: "settled", settled_at: new Date(), settlement_reference: b.reference })
  await audit(req.scope, ctx!.actor, v.tenant_id, "admin.marketplace.settle", "sensitive", { vendor_order_id: v.id, reference: b.reference }, { payout: v.payout })
  return { vendor_order: { id: u.id, vendor_id: u.vendor_id, order_id: u.order_id, settlement_status: u.settlement_status, settled_at: u.settled_at, settlement_reference: u.settlement_reference } }
})
