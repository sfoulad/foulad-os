import { z } from "zod"
import { appRoute } from "../../_route"
import { signInWithPhone } from "../../../../../lib/foulad/onboarding/phone"

/**
 * POST /sedra/app/auth/phone — merchant sign-in with a verified mobile number (Firebase phone ID token). The account
 * that owns this verified number signs in; otherwise a new account is created with the number already verified.
 */
export const POST = appRoute({ auth: false, limit: 10, body: z.object({
  provider: z.enum(["firebase", "dev"]).default("firebase"),
  id_token: z.string().max(4096).optional().describe("Firebase Authentication ID token from a phone (SMS code) sign-in"),
  secret: z.string().max(200).optional().describe("dev provider only (automated tests)"),
  phone: z.string().max(30).optional().describe("dev provider only: fictional test number +1 NXX 555-01XX"),
}).strict().extend({ device_name: z.string().max(80).optional() }) }, async (req, b) => {
  const { provider, device_name, ...input } = b
  return signInWithPhone(req.scope, provider, input, String(req.headers["cf-connecting-ip"] ?? req.headers["x-forwarded-for"] ?? req.ip ?? "").split(",")[0] || null, device_name)
})
