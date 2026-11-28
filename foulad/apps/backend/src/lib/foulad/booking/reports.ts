import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { BOOKING_MODULE } from "../../../modules/booking"
import { addDays, localDate, merge, subtract, weekdayOf, zonedToUtc, type Interval } from "./time"

type Ctx = { container: any; tenantId: string }
const minutes = (ivs: Interval[]) => ivs.reduce((n, [s, e]) => n + (e - s) / 60_000, 0)

/** Calendar window for a view anchored at a local date in the location's (or business default) time zone. */
export function windowFor(anchor: string, view: "day" | "week" | "month", tz: string) {
  let from = anchor, to = addDays(anchor, 1)
  if (view === "week") { from = addDays(anchor, -((weekdayOf(anchor) + 1) % 7)); to = addDays(from, 7) } // weeks start on Saturday (GCC)
  if (view === "month") { from = anchor.slice(0, 8) + "01"; const [y, m] = from.split("-").map(Number); to = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01` }
  return { from, to, start: zonedToUtc(from, "00:00", tz), end: zonedToUtc(to, "00:00", tz) }
}

/** Working minutes for staff (or opening minutes for a resource's location) inside [start, end), minus time off. */
async function scheduledMinutes(c: Ctx, owners: Array<{ id: string; type: "staff" | "resource" | "location" }>, tz: string, from: string, to: string) {
  const svc = c.container.resolve(BOOKING_MODULE)
  const ids = owners.map((o) => o.id)
  if (!ids.length) return new Map<string, number>()
  const [rules, exc] = await Promise.all([
    svc.listBookingRules({ tenant_id: c.tenantId, owner_id: ids }, { take: 10000 }),
    svc.listBookingExceptions({ tenant_id: c.tenantId, owner_id: ids, starts_at: { $lt: zonedToUtc(to, "00:00", tz) }, ends_at: { $gt: zonedToUtc(from, "00:00", tz) } }, { take: 10000 }),
  ])
  const out = new Map<string, number>()
  for (const o of owners) {
    let total = 0
    for (let d = from; d < to; d = addDays(d, 1)) {
      const day = merge(rules.filter((r: any) => r.owner_id === o.id && r.weekday === weekdayOf(d)).map((r: any) => [zonedToUtc(d, r.start_time, tz).getTime(), r.end_time === "24:00" ? zonedToUtc(addDays(d, 1), "00:00", tz).getTime() : zonedToUtc(d, r.end_time, tz).getTime()] as Interval))
      const off = exc.filter((e: any) => e.owner_id === o.id && e.kind !== "extra_availability").map((e: any) => [new Date(e.starts_at).getTime(), new Date(e.ends_at).getTime()] as Interval)
      const extra = exc.filter((e: any) => e.owner_id === o.id && e.kind === "extra_availability").map((e: any) => [new Date(e.starts_at).getTime(), new Date(e.ends_at).getTime()] as Interval)
      total += minutes(subtract(merge([...day, ...extra.filter(([s]) => localDate(new Date(s), tz) === d)]), off))
    }
    out.set(o.id, Math.round(total))
  }
  return out
}

export async function bookingReport(c: Ctx, o: { from: Date; to: Date; tz: string; locationId?: string }) {
  const knex = c.container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const bind: any[] = [c.tenantId, o.from, o.to]
  let loc = ""
  if (o.locationId) { loc = "and location_id = ?"; bind.push(o.locationId) }
  const byStatus = (await knex.raw(
    `select status, count(*)::int as n, coalesce(sum(price), 0)::text as value, coalesce(sum(paid_amount), 0)::text as paid, currency_code
       from foulad_booking where tenant_id = ? and deleted_at is null and starts_at >= ? and starts_at < ? ${loc}
      group by status, currency_code`, bind)).rows
  const count = (s: string[]) => byStatus.filter((r: any) => s.includes(r.status)).reduce((n: number, r: any) => n + r.n, 0)
  const decided = count(["completed", "cancelled", "no_show"])
  const total = count(["hold", "pending_confirmation", "confirmed", "checked_in", "in_progress", "completed", "cancelled", "no_show"])
  const money = (await knex.raw(
    `select currency_code,
            coalesce(sum(price) filter (where status = 'completed'), 0)::text as completed_service_value,
            coalesce(sum(paid_amount) filter (where status not in ('expired','rescheduled')), 0)::text as collected_online,
            coalesce(sum(price - paid_amount) filter (where status in ('confirmed','checked_in','in_progress','completed','pending_confirmation')), 0)::text as outstanding,
            coalesce(sum(((cancellation->>'refunded')::numeric)) filter (where status = 'cancelled'), 0)::text as refunded,
            coalesce(sum(((cancellation->>'retained')::numeric)) filter (where status = 'cancelled'), 0)::text as cancellation_fees_retained
       from foulad_booking where tenant_id = ? and deleted_at is null and starts_at >= ? and starts_at < ? ${loc}
      group by currency_code`, bind)).rows
  const svc = c.container.resolve(BOOKING_MODULE)
  const staff = await svc.listBookingStaffs({ tenant_id: c.tenantId, status: "active" }, { take: 500 })
  const resources = await svc.listBookingResources({ tenant_id: c.tenantId, ...(o.locationId ? { location_id: o.locationId } : {}), status: ["active", "maintenance"] }, { take: 500 })
  const booked = (await knex.raw(
    `select a.target_type, a.target_id, sum(extract(epoch from (least(a.ends_at, ?) - greatest(a.starts_at, ?))) / 60)::int as minutes
       from foulad_booking_allocation a join foulad_booking b on b.id = a.booking_id
      where a.tenant_id = ? and a.deleted_at is null and b.status not in ('cancelled','expired','rescheduled','hold')
        and a.starts_at < ? and a.ends_at > ? ${o.locationId ? "and b.location_id = ?" : ""}
      group by 1, 2`, [o.to, o.from, c.tenantId, o.to, o.from, ...(o.locationId ? [o.locationId] : [])])).rows
  const from = localDate(o.from, o.tz), to = localDate(new Date(o.to.getTime() - 1), o.tz)
  const sched = await scheduledMinutes(c, [...staff.map((s: any) => ({ id: s.id, type: "staff" as const })), ...resources.map((r: any) => ({ id: r.location_id, type: "location" as const }))], o.tz, from, addDays(to, 1))
  const util = (bookedMin: number, avail: number) => (avail > 0 ? Math.round((bookedMin / avail) * 1000) / 10 : null)
  return {
    period: { from: o.from.toISOString(), to: o.to.toISOString(), timezone: o.tz },
    counts: Object.fromEntries(byStatus.map((r: any) => [r.status, r.n])),
    total_bookings: total,
    cancellation_rate_pct: decided ? Math.round((count(["cancelled"]) / total) * 1000) / 10 : 0,
    no_show_rate_pct: decided ? Math.round((count(["no_show"]) / Math.max(1, count(["completed", "no_show"]))) * 1000) / 10 : 0,
    money: money.map((m: any) => ({ ...m, note: "completed_service_value = price of completed services; collected_online = deposits/prepayments captured; outstanding = still to collect (usually at the location)" })),
    staff_utilization: staff.map((s: any) => {
      const b = booked.find((x: any) => x.target_type === "staff" && x.target_id === s.id)?.minutes ?? 0
      const avail = sched.get(s.id) ?? 0
      return { staff_id: s.id, name: s.display_name, booked_minutes: b, scheduled_minutes: avail, utilization_pct: util(b, avail) }
    }),
    resource_utilization: resources.map((r: any) => {
      const b = booked.find((x: any) => x.target_type === "resource" && x.target_id === r.id)?.minutes ?? 0
      const avail = (sched.get(r.location_id) ?? 0) * Number(r.capacity)
      return { resource_id: r.id, name: r.name, type: r.type, capacity: r.capacity, booked_minutes: b, open_minutes_x_capacity: avail, utilization_pct: util(b, avail) }
    }),
  }
}
