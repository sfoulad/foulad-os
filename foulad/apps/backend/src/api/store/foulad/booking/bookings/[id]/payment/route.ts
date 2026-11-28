import { bookingRoute, ownBooking } from "../../../_shared"
import { startPayment } from "../../../../../../../lib/foulad/booking/engine"

/**
 * POST /store/sedra/booking/bookings/:id/payment { provider_id?, data? } — start paying the deposit/prepayment.
 * Uses the business's enabled providers (sandbox today). Then call /confirm; success is verified server-side.
 */
export const POST = bookingRoute({ limit: 20, key: "payment" }, async (req, t) => {
  const b = await ownBooking(req, t.id, req.params.id)
  const providers: string[] = t.settings?.payment_providers ?? []
  const body: any = req.body ?? {}
  return startPayment({ container: req.scope, tenantId: t.id }, b, String(body.provider_id ?? providers[0] ?? ""), providers, body.data)
})
