import { bookingRoute } from "../_shared"
import { computeSlots } from "../../../../../lib/foulad/booking/availability"
import { FouladError } from "../../../../../lib/foulad/errors"
import { ownerTenantOfService } from "../_shared"

/**
 * GET /store/sedra/booking/availability?service_id&location_id&staff_id=&from_date=YYYY-MM-DD&days=1..14
 * Real start times only. Grouped by local date in the location's time zone.
 */
export const GET = bookingRoute({ limit: 60, key: "availability" }, async (req, t) => {
  const q = req.query as any
  if (!q.service_id || !q.location_id) throw new FouladError("invalid_input", "service_id and location_id are required")
  if (q.from_date && !/^\d{4}-\d{2}-\d{2}$/.test(String(q.from_date))) throw new FouladError("invalid_input", "from_date must be YYYY-MM-DD")
  const days = Math.min(Math.max(Number(q.days ?? 7) || 7, 1), 14)
  const owner = await ownerTenantOfService(req, t.id, String(q.service_id))
  const r = await computeSlots({ container: req.scope, tenantId: owner }, { serviceId: String(q.service_id), locationId: String(q.location_id), staffId: q.staff_id ? String(q.staff_id) : undefined, fromDate: q.from_date, days })
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: r.timezone, year: "numeric", month: "2-digit", day: "2-digit" })
  const dates: Record<string, any[]> = {}
  for (const s of r.slots) (dates[fmt.format(new Date(s.starts_at))] ??= []).push({ starts_at: s.starts_at, ends_at: s.ends_at, staff: s.staff })
  return { timezone: r.timezone, service_id: r.service.id, location_id: r.location.id, dates: Object.entries(dates).map(([date, slots]) => ({ date, slots })) }
})
