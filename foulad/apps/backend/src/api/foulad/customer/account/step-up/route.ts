import { z } from "zod"
import { route } from "../../_lib"
import { clientIp } from "../../../../../lib/foulad/client-ip"
import { stepUp } from "../../../../../lib/foulad/shopper-phone/step-up"

const Body = z.discriminatedUnion("method", [
  z.object({ method: z.literal("email"), email: z.string().min(3).max(254), code: z.string().max(10).optional(), locale: z.enum(["en", "ar"]).optional() }).strict(),
  z.object({ method: z.enum(["google", "apple"]), id_token: z.string().min(20).max(5000), nonce: z.string().max(200).optional() }).strict(),
])

/**
 * POST /sedra/customer/account/step-up — a phone session proves a second method (ADR 0018):
 * `{method: "email", email}` sends a code, `{method: "email", email, code}` checks it, `{method: "google"|"apple",
 * id_token, nonce?}`. Returns a new token whose window covers everything since that method was linked. A phone-only
 * account adds its first method here (nothing older is unlocked by it). 409 identity_in_use / email_in_use when
 * another account holds the method.
 */
export const POST = route({ limit: 10, body: Body }, async (req, b, id) => stepUp(req.scope, req as any, id!, b as any, clientIp(req as any)))
