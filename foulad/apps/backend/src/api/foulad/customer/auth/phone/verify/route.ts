import { z } from "zod"
import { route } from "../../../_lib"
import { FouladError } from "../../../../../../lib/foulad/errors"
import { APP_CHECK_HEADER } from "../../../../../../lib/foulad/shopper-phone/app-check"
import { verifyPhoneSignIn } from "../../../../../../lib/foulad/shopper-phone/flow"
import { requireRecentSignIn } from "../../../../../../lib/foulad/shopper-phone/identity"

const Body = z.object({
  verification_id: z.string().min(8).max(64),
  code: z.string().max(10).optional(),
  choice: z.enum(["continue", "new_account"]).optional(),
  link: z.boolean().optional(),
}).strict().refine((b) => !!b.code || !!b.choice, { path: ["code"], message: "code (or choice after phone_reassignment_check) is required" })

/**
 * POST /sedra/customer/auth/phone/verify — checks the code (5 attempts per code, a daily cap of wrong codes per
 * number) and signs in. `link: true` adds the number to the signed-in account instead (customer token with a sign-in
 * in the last 10 minutes). After `phone_reassignment_check` the client resends the same verification_id with
 * `choice` (no new SMS). Returns a customer token. ADR 0018.
 */
export const POST = route({ auth: false, limit: 20, body: Body }, async (req, b, customerId) => {
  let linkTo: string | null = null
  if (b.link) {
    if (!customerId) throw new FouladError("unauthenticated", "Sign in to your Sedra account")
    requireRecentSignIn(String(req.headers.authorization ?? ""))
    linkTo = customerId
  }
  return verifyPhoneSignIn(req.scope, { verification_id: b.verification_id, code: b.code ?? null, choice: b.choice ?? null }, { linkTo, appCheckHeader: req.headers[APP_CHECK_HEADER] })
})
