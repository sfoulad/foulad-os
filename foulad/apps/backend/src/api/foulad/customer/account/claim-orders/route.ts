import { z } from "zod"
import { assertVisible, createdAtOf, filterVisible, requireSecondFactorFor } from "../../../../../lib/foulad/shopper-phone/step-up"
import { route } from "../../_lib"
import * as A from "../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

/** POST /sedra/customer/account/claim-orders — attaches past guest orders placed with an email you have proved. */
export const POST = route({ limit: 10 }, async (req, _b, id) => { await requireSecondFactorFor(req as any, id!, "change"); return A.claimGuestOrders(req.scope, id!) })
