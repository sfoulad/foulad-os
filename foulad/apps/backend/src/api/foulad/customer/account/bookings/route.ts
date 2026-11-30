import { z } from "zod"
import { assertVisible, createdAtOf, filterVisible, requireSecondFactorFor } from "../../../../../lib/foulad/shopper-phone/step-up"
import { route } from "../../_lib"
import * as A from "../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

/** GET /sedra/customer/account/bookings — your reservations (this store, or every Sedra store). */
export const GET = route({}, async (req, _b, id, tenant) => {
  const since = await requireSecondFactorFor(req as any, id!, "history")
  const bookings = await A.listBookings(req.scope, id!, tenant)
  if (since === null) return { bookings }
  const at = await createdAtOf(req.scope, "foulad_booking", bookings.map((b: any) => b.id))
  return { bookings: filterVisible(bookings, since, (b: any) => at.get(b.id)), restricted: true }
})
