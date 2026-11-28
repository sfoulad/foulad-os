import { bookingRoute, customerView, ownBooking } from "../../_shared"
import { BOOKING_MODULE } from "../../../../../../modules/booking"

/** GET /store/sedra/booking/bookings/:id — own booking (customer token or x-booking-token). */
export const GET = bookingRoute({}, async (req, t) => {
  const b = await ownBooking(req, t.id, req.params.id)
  const staff = b.staff_id ? (await (req.scope as any).resolve(BOOKING_MODULE).listBookingStaffs({ id: b.staff_id }, { take: 1 }))[0] : null
  return { booking: customerView(b, staff?.display_name) }
})
