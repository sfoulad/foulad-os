import { z } from "zod"
import { assertVisible, createdAtOf, filterVisible, requireSecondFactorFor } from "../../../../../lib/foulad/shopper-phone/step-up"
import { route } from "../../_lib"
import * as A from "../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

/** GET/POST /sedra/customer/account/profile — name, phone, preferred language; email and sign-in methods are read-only here. */
export const GET = route({}, async (req, _b, id) => {
  const since = await requireSecondFactorFor(req as any, id!, "history")
  const p: any = await A.getProfile(req.scope, id!)
  if (since === null) return p
  // Phone session (ADR 0018): an earlier owner's name, email and phone are not shown.
  return { ...p, first_name: null, last_name: null, email: null, phone: null, sign_in_methods: undefined, restricted: true, prompts: ["add_email"] }
})
export const POST = route({ limit: 30, body: z.object({ first_name: z.string().max(80).nullable().optional(), last_name: z.string().max(80).nullable().optional(), phone: z.string().max(30).nullable().optional(), preferred_language: z.enum(["en", "ar"]).nullable().optional() }).strict() }, async (req, b, id) => { await requireSecondFactorFor(req as any, id!, "change"); return A.updateProfile(req.scope, id!, b) })
