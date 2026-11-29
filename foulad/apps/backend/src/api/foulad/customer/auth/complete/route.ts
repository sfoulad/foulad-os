import { z } from "zod"
import { route } from "../../_lib"
import * as A from "../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

/** POST /sedra/customer/auth/complete { code } — exchanges the one-time code from an Apple/Google redirect for a token. */
export const POST = route({ auth: false, limit: 30, body: z.object({ code: z.string().min(10).max(100) }).strict() }, async (req, b) => {
  const v = await Auth.takeCompletionCode(req.scope, b.code)
  return { token: v.token, token_type: "Bearer", customer_id: v.customer_id, return_to: v.return_to }
})
