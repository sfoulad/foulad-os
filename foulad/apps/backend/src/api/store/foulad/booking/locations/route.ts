import { bookingRoute } from "../_shared"
import { BOOKING_MODULE } from "../../../../../modules/booking"

/** GET /store/sedra/booking/locations — active locations (name, address, time zone, phone). */
export const GET = bookingRoute({}, async (req, t) => ({
  locations: (await (req.scope as any).resolve(BOOKING_MODULE).listBookingLocations({ tenant_id: t.id, status: "active" }, { take: 200, order: { name: "ASC" } }))
    .map((l: any) => ({ id: l.id, name: l.name, name_ar: l.name_ar, address: l.address, timezone: l.timezone, phone: l.phone })),
}))
