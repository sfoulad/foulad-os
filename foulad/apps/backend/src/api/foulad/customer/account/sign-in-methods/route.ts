import { z } from "zod"
import { assertVisible, createdAtOf, filterVisible, requireSecondFactorFor } from "../../../../../lib/foulad/shopper-phone/step-up"
import { route } from "../../_lib"
import * as A from "../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

/** GET /sedra/customer/account/sign-in-methods; POST { provider, id_token, nonce? } links Apple or Google to this account. */
export const GET = route({}, async (req, _b, id) => {
  const since = await requireSecondFactorFor(req as any, id!, "history")
  const methods = await Auth.listSignInMethods(req.scope, id!)
  // Phone session: methods are listed without their email addresses.
  return { methods: since === null ? methods : methods.map((m: any) => ({ ...m, email: null })) }
})
export const POST = route({ limit: 10, body: z.object({ provider: z.enum(["apple", "google"]), id_token: z.string().min(20).max(5000), nonce: z.string().max(200).optional() }).strict() }, async (req, b, id) => {
  await requireSecondFactorFor(req as any, id!, "change")
  await Auth.signInWithProviderToken(req.scope, b.provider, b.id_token, b.nonce, null, id)
  return { methods: await Auth.listSignInMethods(req.scope, id!) }
})
