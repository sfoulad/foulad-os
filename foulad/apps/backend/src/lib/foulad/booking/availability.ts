import { BOOKING_MODULE } from "../../../modules/booking"
import { FouladError } from "../errors"
import { addDays, contains, intersect, localDate, merge, subtract, weekdayOf, zonedToUtc, type Interval } from "./time"

/**
 * Server-side availability. A slot exists only when, for the whole occupied block
 * [start - prep, start + duration + cleanup + buffer):
 *  - the location is open (weekly rules, minus location holidays),
 *  - an eligible staff member works (weekly rules + extra availability, minus time off) and is not allocated,
 *  - every required resource type has enough free units (capacity minus overlapping allocations, no maintenance),
 *  - the start respects minimum notice and maximum advance booking.
 * Nothing is invented: no rules means no availability.
 */
export type SlotStaff = { id: string; name: string }
export type Slot = { starts_at: string; ends_at: string; staff: SlotStaff[] }

type Ctx = { container: any; tenantId: string }
const MIN = 60_000
const num = (v: any) => Number(v)

export async function loadServiceContext(c: Ctx, serviceId: string, locationId: string) {
  const svc = c.container.resolve(BOOKING_MODULE)
  const [service] = await svc.listBookingServices({ id: serviceId, tenant_id: c.tenantId }, { take: 1 })
  if (!service || service.status !== "active") throw new FouladError("not_found", "Service not found")
  const [location] = await svc.listBookingLocations({ id: locationId, tenant_id: c.tenantId }, { take: 1 })
  if (!location || location.status !== "active") throw new FouladError("not_found", "Location not found")
  if (!(service.location_ids ?? []).includes(location.id)) throw new FouladError("invalid_input", "This service is not offered at this location")
  const allStaff = await svc.listBookingStaffs({ tenant_id: c.tenantId, status: "active", bookable: true }, { take: 500 })
  const staff = allStaff.filter((s: any) => (s.location_ids ?? []).includes(location.id) && (!service.staff_ids?.length || service.staff_ids.includes(s.id)))
  const reqs: Array<{ type: string; quantity: number }> = service.resource_requirements ?? []
  const resources = reqs.length ? await svc.listBookingResources({ tenant_id: c.tenantId, location_id: location.id, type: reqs.map((r) => r.type), status: "active" }, { take: 500 }) : []
  return { service, location, staff, resources, reqs }
}

export function blockFor(service: any, start: Date) {
  const s = start.getTime()
  return {
    starts_at: new Date(s),
    ends_at: new Date(s + num(service.duration_min) * MIN),
    block_starts_at: new Date(s - num(service.prep_min) * MIN),
    block_ends_at: new Date(s + (num(service.duration_min) + num(service.cleanup_min) + num(service.buffer_min)) * MIN),
  }
}

export async function computeSlots(c: Ctx, o: { serviceId: string; locationId: string; staffId?: string; fromDate?: string; days?: number; excludeBookingId?: string; now?: Date; onlyStart?: Date }) {
  const { service, location, staff: eligible, resources, reqs } = await loadServiceContext(c, o.serviceId, o.locationId)
  const staff = o.staffId ? eligible.filter((s: any) => s.id === o.staffId) : eligible
  if (o.staffId && !staff.length) throw new FouladError("invalid_input", "This staff member does not provide this service here")
  const tz = location.timezone || "Asia/Bahrain"
  const now = o.now ?? new Date()
  const days = Math.min(Math.max(o.days ?? 7, 1), 31)
  const fromDate = o.onlyStart ? localDate(o.onlyStart, tz) : o.fromDate ?? localDate(now, tz)
  const toDate = addDays(fromDate, o.onlyStart ? 1 : days)
  const rangeStart = zonedToUtc(addDays(fromDate, -1), "00:00", tz)
  const rangeEnd = zonedToUtc(addDays(toDate, 1), "00:00", tz)
  const svc = c.container.resolve(BOOKING_MODULE)
  const ownerIds = [location.id, ...staff.map((s: any) => s.id), ...resources.map((r: any) => r.id)]
  const [rules, exceptions, allocations] = await Promise.all([
    svc.listBookingRules({ tenant_id: c.tenantId, owner_id: ownerIds }, { take: 5000 }),
    svc.listBookingExceptions({ tenant_id: c.tenantId, owner_id: ownerIds, starts_at: { $lt: rangeEnd }, ends_at: { $gt: rangeStart } }, { take: 5000 }),
    svc.listBookingAllocations({ tenant_id: c.tenantId, active: true, target_id: [...staff.map((s: any) => s.id), ...resources.map((r: any) => r.id)], starts_at: { $lt: rangeEnd }, ends_at: { $gt: rangeStart } }, { take: 20000 }),
  ])
  const allocs = allocations.filter((a: any) => a.booking_id !== o.excludeBookingId)

  const weekly = (ownerId: string, ownerType: string, date: string, restrictLocation?: string): Interval[] =>
    rules
      .filter((r: any) => r.owner_id === ownerId && r.owner_type === ownerType && r.weekday === weekdayOf(date) && (!restrictLocation || !r.location_id || r.location_id === restrictLocation))
      .map((r: any) => [zonedToUtc(date, r.start_time, tz).getTime(), r.end_time === "24:00" ? zonedToUtc(addDays(date, 1), "00:00", tz).getTime() : zonedToUtc(date, r.end_time, tz).getTime()] as Interval)
  const exc = (ownerId: string, kinds: string[]): Interval[] =>
    exceptions.filter((e: any) => e.owner_id === ownerId && kinds.includes(e.kind)).map((e: any) => [new Date(e.starts_at).getTime(), new Date(e.ends_at).getTime()] as Interval)
  const busy = (targetId: string): Interval[] => allocs.filter((a: any) => a.target_id === targetId).map((a: any) => [new Date(a.starts_at).getTime(), new Date(a.ends_at).getTime()] as Interval)

  const earliest = now.getTime() + num(service.min_notice_min) * MIN
  const latest = now.getTime() + num(service.max_advance_days) * 86_400_000
  const step = Math.max(5, num(service.slot_interval_min)) * MIN
  const slots: Slot[] = []

  for (let d = fromDate; d < toDate; d = addDays(d, 1)) {
    const locOpen = subtract(weekly(location.id, "location", d), exc(location.id, ["holiday", "time_off"]))
    if (!locOpen.length) continue
    // Staff free time for the day.
    const staffFree = new Map<string, Interval[]>()
    for (const s of staff) {
      const working = merge([...weekly(s.id, "staff", d, location.id), ...exc(s.id, ["extra_availability"])])
      const free = subtract(intersect(working, locOpen), [...exc(s.id, ["time_off", "holiday"]), ...busy(s.id)])
      if (free.length) staffFree.set(s.id, free)
    }
    if (!staffFree.size) continue
    const dayStart = zonedToUtc(d, "00:00", tz).getTime()
    const dayEnd = zonedToUtc(addDays(d, 1), "00:00", tz).getTime()
    const candidates = o.onlyStart ? [o.onlyStart.getTime()] : (() => {
      const out: number[] = []
      for (let t = dayStart; t < dayEnd; t += step) out.push(t)
      return out
    })()
    for (const t of candidates) {
      if (t < earliest || t > latest) continue
      const b = blockFor(service, new Date(t))
      const bs = b.block_starts_at.getTime(), be = b.block_ends_at.getTime()
      if (!contains(locOpen, bs, be)) continue
      const free = staff.filter((s: any) => contains(staffFree.get(s.id) ?? [], bs, be))
      if (!free.length) continue
      if (!resourcesFree(reqs, resources, (r) => {
        const hours = weekly(r.id, "resource", d)
        const open = hours.length ? intersect(hours, locOpen) : locOpen
        return contains(subtract(open, exc(r.id, ["maintenance", "time_off", "holiday"])), bs, be)
      }, (r) => allocs.filter((a: any) => a.target_id === r.id && new Date(a.starts_at).getTime() < be && new Date(a.ends_at).getTime() > bs).length, bs, be)) continue
      slots.push({ starts_at: b.starts_at.toISOString(), ends_at: b.ends_at.toISOString(), staff: free.map((s: any) => ({ id: s.id, name: s.display_name })) })
    }
  }
  return { service, location, timezone: tz, slots }
}

function resourcesFree(reqs: Array<{ type: string; quantity: number }>, resources: any[], usable: (r: any) => boolean, used: (r: any) => number, _bs: number, _be: number) {
  for (const req of reqs) {
    let freeUnits = 0
    for (const r of resources.filter((x) => x.type === req.type && usable(x))) freeUnits += Math.max(0, num(r.capacity) - used(r))
    if (freeUnits < Math.max(1, req.quantity)) return false
  }
  return true
}
