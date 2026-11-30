import { z } from "zod"
import { assertVisible, createdAtOf, filterVisible, requireSecondFactorFor } from "../../../../../../lib/foulad/shopper-phone/step-up"
import { route } from "../../../_lib"
import * as A from "../../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

/** GET /sedra/customer/account/orders/:id — items, totals, payment (outstanding, method, instructions), delivery status, tracking and requests. */
export const GET = route({}, async (req, _b, id, tenant) => {
  const since = await requireSecondFactorFor(req as any, id!, "history")
  const o = await A.getOrder(req.scope, id!, req.params.id, tenant)
  assertVisible(o.created_at, since)
  return o
})
