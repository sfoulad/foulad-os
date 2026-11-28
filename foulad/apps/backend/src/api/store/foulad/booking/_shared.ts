import crypto from "crypto"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { storeTenant } from "../_tenant"
import { FouladError } from "../../../../lib/foulad/errors"
import { sendError } from "../../../../lib/foulad/http"
import { rateLimit } from "../../../../lib/foulad/rate-limit"
import { activeModules } from "../../../../lib/foulad/business-modules"
import { fmtMoney, isGuestTokenValid } from "../../../../lib/foulad/booking/engine"
import { BOOKING_MODULE } from "../../../../modules/booking"

export const ipOf = (req: MedusaRequest) => String(req.headers["cf-connecting-ip"] ?? req.headers["x-forwarded-for"] ?? req.ip ?? "").split(",")[0].trim()
export const visitorKey = (req: MedusaRequest) => {
  const cust = (req as any).auth_context?.actor_type === "customer" ? (req as any).auth_context.actor_id : null
  return cust ? `customer:${cust}` : `guest:${crypto.createHash("sha256").update(ipOf(req)).digest("hex").slice(0, 16)}`
}

/** Public booking endpoints: resolves the business from the publishable key and requires the reservations module. */
export function bookingRoute(opts: { limit?: number; key?: string }, fn: (req: MedusaRequest, t: any) => Promise<any>) {
  return async (req: MedusaRequest, res: MedusaResponse) => {
    try {
      if (!rateLimit(`store-booking:${opts.key ?? req.path}:${ipOf(req)}`, opts.limit ?? 60).allowed) throw new FouladError("rate_limited", "Too many requests")
      const { tenant } = await storeTenant(req)
      if (!(await activeModules(req.scope, tenant.id)).has("reservations")) throw new FouladError("not_found", "This store does not take bookings")
      res.setHeader("Cache-Control", "no-store")
      res.json(await fn(req, tenant))
    } catch (e) {
      sendError(res, e)
    }
  }
}

/** The caller may access this booking: its customer, or a guest presenting the booking token. */
export async function ownBooking(req: MedusaRequest, tenantId: string, id: string) {
  const [b] = await (req.scope as any).resolve(BOOKING_MODULE).listBookings({ id, tenant_id: tenantId }, { take: 1 })
  const ctx = (req as any).auth_context
  const mine = b && ((b.customer_id && ctx?.actor_type === "customer" && ctx.actor_id === b.customer_id) || isGuestTokenValid(b, String(req.headers["x-booking-token"] ?? "")))
  if (!mine) throw new FouladError("not_found", "Booking not found")
  return b
}

/** Customer-safe booking view (no internal notes, staff schedules or other customers). */
export const customerView = (b: any, staffName?: string | null) => ({
  id: b.id, reference: b.reference, status: b.status, service_id: b.service_id, location_id: b.location_id,
  staff: b.staff_id ? { id: b.staff_id, name: staffName ?? null } : null,
  starts_at: b.starts_at, ends_at: b.ends_at, hold_expires_at: b.hold_expires_at,
  price: fmtMoney(b.price, b.currency_code), currency_code: b.currency_code, deposit_amount: fmtMoney(b.deposit_amount, b.currency_code), paid_amount: fmtMoney(b.paid_amount, b.currency_code),
  payment_mode: b.payment_mode, payment_status: b.payment_status, policy: b.policy_snapshot, cancellation: b.cancellation ? { at: b.cancellation.at, refunded: b.cancellation.refunded, retained: b.cancellation.retained } : null,
  rescheduled_to_id: b.rescheduled_to_id,
})
