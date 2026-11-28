import { bookingRoute, customerView, ownBooking } from "../../../_shared"
import { FouladError } from "../../../../../../../lib/foulad/errors"
import { rescheduleBooking } from "../../../../../../../lib/foulad/booking/engine"

/** POST /store/sedra/booking/bookings/:id/reschedule { starts_at, staff_id? } — within the service's rescheduling window. */
export const POST = bookingRoute({ limit: 10, key: "reschedule" }, async (req, t) => {
  const b = await ownBooking(req, t.id, req.params.id)
  const body: any = req.body ?? {}
  const startsAt = new Date(String(body.starts_at ?? ""))
  if (isNaN(startsAt.getTime())) throw new FouladError("invalid_input", "starts_at must be an ISO date-time")
  const r = await rescheduleBooking({ container: req.scope, tenantId: b.tenant_id }, b.id, b.customer_id ? `customer:${b.customer_id}` : "guest", { startsAt, staffId: body.staff_id, byMerchant: false, channel: "website" })
  return { booking: customerView(r.booking), previous_booking_id: r.previous_booking_id }
})
