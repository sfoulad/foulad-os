import { assertQaBookingAllowed, bookingRoute, ownBooking } from "../../../_shared"
import { startPayment } from "../../../../../../../lib/foulad/booking/engine"
import { TENANT_MODULE } from "../../../../../../../modules/tenant"

/**
 * POST /store/sedra/booking/bookings/:id/payment { provider_id?, data? } — start paying the deposit/prepayment.
 * Uses the business's enabled providers (sandbox today). Then call /confirm; success is verified server-side.
 */
export const POST = bookingRoute({ limit: 20, key: "payment" }, async (req, t) => {
  const b = await ownBooking(req, t.id, req.params.id)
  await assertQaBookingAllowed(req, b.tenant_id, b)
  // Payment goes to the business that delivers the service (its own providers), never to the marketplace.
  const owner = b.tenant_id === t.id ? t : await (req.scope as any).resolve(TENANT_MODULE).retrieveTenant(b.tenant_id)
  const providers: string[] = owner.settings?.payment_providers ?? []
  const body: any = req.body ?? {}
  return startPayment({ container: req.scope, tenantId: b.tenant_id }, b, String(body.provider_id ?? providers[0] ?? ""), providers, body.data)
})
