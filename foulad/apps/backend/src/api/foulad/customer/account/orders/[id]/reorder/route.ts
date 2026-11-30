import { z } from "zod"
import { assertVisible, createdAtOf, filterVisible, requireSecondFactorFor } from "../../../../../../../lib/foulad/shopper-phone/step-up"
import { route } from "../../../../_lib"
import * as A from "../../../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

/** GET /sedra/customer/account/orders/:id/reorder — items that can be added to a cart again (prices are recalculated at checkout). */
export const GET = route({}, async (req, _b, id, tenant) => {
  const since = await requireSecondFactorFor(req as any, id!, "history")
  if (since !== null) assertVisible((await A.getOrder(req.scope, id!, req.params.id, tenant)).created_at, since)
  return A.reorderItems(req.scope, id!, req.params.id, tenant)
})
