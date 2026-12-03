import { assertQaBookingAllowed, bookingRoute, customerView, ownBooking } from "../../../_shared"
import { assertBookingPayer } from "../../../../../../../lib/foulad/booking/payment-sign-in"
import { confirmHold } from "../../../../../../../lib/foulad/booking/engine"

/** POST /store/sedra/booking/bookings/:id/confirm { accept_policy } — confirms the hold (payment verified server-side). */
export const POST = bookingRoute({ limit: 20, key: "confirm" }, async (req, t) => {
  const b = await ownBooking(req, t.id, req.params.id)
  // D15 (flag on): capturing a deposit needs the signed-in customer the booking belongs to.
  const ctx = (req as any).auth_context
  await assertBookingPayer(req.scope, b, ctx?.actor_type === "customer" ? String(ctx.actor_id) : null)
  await assertQaBookingAllowed(req, b.tenant_id, b)
  const r = await confirmHold({ container: req.scope, tenantId: b.tenant_id }, b.id, b.customer_id ? `customer:${b.customer_id}` : "guest", { acceptPolicy: (req.body as any)?.accept_policy === true })
  return { booking: customerView(r.booking) }
})
