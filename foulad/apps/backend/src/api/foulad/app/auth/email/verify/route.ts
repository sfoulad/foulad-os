import { z } from "zod"
import { appRoute } from "../../../_route"
import { verifyEmailCodeOnly } from "../../../../../../lib/foulad/customer-auth"
import { userForIdentity, issueSession } from "../../../../../../lib/foulad/app-auth"

/** POST /sedra/app/auth/email/verify — confirm the code and sign in (links to the account with this verified email). */
export const POST = appRoute({ auth: false, limit: 10, body: z.object({ email: z.string().max(254), code: z.string().max(10), device_name: z.string().max(80).optional() }).strict() }, async (req, b) => {
  const email = await verifyEmailCodeOnly(req.scope, b.email, b.code, "app")
  const userId = await userForIdentity(req.scope, { provider: "email", subject: email, email, emailVerified: true, privateRelay: false })
  return issueSession(req.scope, userId, "email", b.device_name)
})
