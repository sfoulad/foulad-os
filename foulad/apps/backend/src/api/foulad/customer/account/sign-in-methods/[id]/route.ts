import { z } from "zod"
import { assertVisible, createdAtOf, filterVisible, requireSecondFactorFor } from "../../../../../../lib/foulad/shopper-phone/step-up"
import { route } from "../../../_lib"
import * as A from "../../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

/** DELETE /sedra/customer/account/sign-in-methods/:id — never the last one. */
export const DELETE = route({ limit: 10 }, async (req, _b, id) => { await requireSecondFactorFor(req as any, id!, "change"); return Auth.removeSignInMethod(req.scope, id!, req.params.id) })
