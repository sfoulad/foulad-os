import { bookingRoute, customerView, ownBooking } from "../../../_shared"
import { cancelBooking, cancellationTerms } from "../../../../../../../lib/foulad/booking/engine"

/**
 * POST /store/sedra/booking/bookings/:id/cancel { confirm: true } — cancel under the accepted policy.
 * Without confirm:true it only returns the terms (refund and any retained fee) so the customer can decide.
 */
export const POST = bookingRoute({ limit: 20, key: "cancel" }, async (req, t) => {
  const b = await ownBooking(req, t.id, req.params.id)
  if ((req.body as any)?.confirm !== true) return { terms: cancellationTerms(b, new Date(), false), confirmed: false }
  const r = await cancelBooking({ container: req.scope, tenantId: b.tenant_id }, b.id, b.customer_id ? `customer:${b.customer_id}` : "guest", { byMerchant: false, reason: "customer" })
  return { booking: customerView(r.booking), confirmed: true }
})
