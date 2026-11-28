import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { BOOKING_MODULE } from "../modules/booking"
import { notifyUsers, recipientsFor } from "../lib/foulad/push"

const TEXT: Record<string, string> = {
  confirmed: "Booking confirmed", pending_confirmation: "Booking needs your approval", cancelled: "Booking cancelled",
  rescheduled: "Booking rescheduled", no_show: "Customer did not show up", expired: "", hold: "", checked_in: "", in_progress: "", completed: "",
}

/** Notifies business managers/owners and the assigned staff member about booking changes (push + inbox). */
export default async function bookingNotifications({ event, container }: SubscriberArgs<{ booking_id: string; tenant_id: string; to: string; from: string | null }>) {
  const title = TEXT[event.data.to]
  if (!title) return
  const svc: any = container.resolve(BOOKING_MODULE)
  const [b] = await svc.listBookings({ id: event.data.booking_id }, { take: 1 })
  if (!b) return
  const staff = b.staff_id ? (await svc.listBookingStaffs({ id: b.staff_id }, { take: 1 }))[0] : null
  const users = [...(await recipientsFor(container, b.tenant_id)), ...(staff?.user_id ? [staff.user_id] : [])]
  await notifyUsers(container, users, { title, body: `${b.reference} · ${new Date(b.starts_at).toISOString().replace("T", " ").slice(0, 16)} UTC`, data: { type: "booking", booking_id: b.id, tenant_id: b.tenant_id, status: event.data.to } })
}

export const config: SubscriberConfig = { event: "foulad.booking.status_changed" }
