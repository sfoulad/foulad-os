import { bookingRoute } from "../_shared"
import { fmtMoney } from "../../../../../lib/foulad/booking/engine"
import { BOOKING_MODULE } from "../../../../../modules/booking"

/** GET /store/sedra/booking/services?location_id= — services customers can book online. */
export const GET = bookingRoute({}, async (req, t) => {
  const rows = await (req.scope as any).resolve(BOOKING_MODULE).listBookingServices({ tenant_id: t.id, status: "active", online_bookable: true }, { take: 500, order: { name: "ASC" } })
  const loc = (req.query as any).location_id
  return {
    services: rows.filter((s: any) => !loc || (s.location_ids ?? []).includes(loc)).map((s: any) => ({
      id: s.id, name: s.name, name_ar: s.name_ar, description: s.description, description_ar: s.description_ar, category: s.category, images: s.images ?? [],
      price: fmtMoney(s.price, s.currency_code), currency_code: s.currency_code, duration_min: s.duration_min, location_ids: s.location_ids,
      deposit: s.deposit ?? { type: "none" }, cancellation_policy: s.cancellation_policy ?? null, reschedule_policy: s.reschedule_policy ?? null, requires_confirmation: s.requires_confirmation,
    })),
  }
})
