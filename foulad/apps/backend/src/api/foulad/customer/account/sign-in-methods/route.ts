import { z } from "zod"
import { assertVisible, createdAtOf, filterVisible, requireSecondFactorFor } from "../../../../../lib/foulad/shopper-phone/step-up"
import { route } from "../../_lib"
import * as A from "../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

/** GET /sedra/customer/account/sign-in-methods; POST { provider, id_token, nonce? } links Apple or Google to this account
 * (signed in within 10 minutes; 409 identity_in_use for another account's method; audited; never merges). A phone
 * session sees the methods without their email addresses and must step up before linking (ADR 0018). */
export const GET = route({}, async (req, _b, id) => {
  const since = await requireSecondFactorFor(req as any, id!, "history")
  const methods = await Auth.listSignInMethods(req.scope, id!)
  return { methods: since === null ? methods : methods.map((m: any) => ({ ...m, email: null })) }
})
export const POST = route({ limit: 10, body: z.object({ provider: z.enum(["apple", "google"]), id_token: z.string().min(20).max(5000), nonce: z.string().max(200).optional() }).strict() }, async (req, b, id) => {
  // A phone-origin session links a method that keeps the session's window for good (ADR 0018).
  const since = await requireSecondFactorFor(req as any, id!, "change")
  await Auth.linkCustomerSignInMethod(req.scope, id!, req.headers.authorization, b.provider, b.id_token, b.nonce, since)
  return { methods: await Auth.listSignInMethods(req.scope, id!) }
})
