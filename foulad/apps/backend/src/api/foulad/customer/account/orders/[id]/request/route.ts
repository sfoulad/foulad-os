import { z } from "zod"
import { assertVisible, createdAtOf, filterVisible, requireSecondFactorFor } from "../../../../../../../lib/foulad/shopper-phone/step-up"
import { route } from "../../../../_lib"
import * as A from "../../../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

/** POST /sedra/customer/account/orders/:id/request { kind: cancel|return, reason } — asks the business; it decides under its policy. */
export const POST = route({ limit: 10, body: z.object({ kind: z.enum(["cancel", "return"]), reason: z.string().min(3).max(500) }).strict() }, async (req, b, id, tenant) => {
  const since = await requireSecondFactorFor(req as any, id!, "history")
  if (since !== null) assertVisible((await A.getOrder(req.scope, id!, req.params.id, tenant)).created_at, since)
  return { request: await A.requestOnOrder(req.scope, id!, req.params.id, b.kind, b.reason, tenant) }
})
