import { z } from "zod"
import { route } from "../../../_lib"
import { APP_CHECK_HEADER } from "../../../../../../lib/foulad/shopper-phone/app-check"
import { phoneClientIp, startPhoneSignIn } from "../../../../../../lib/foulad/shopper-phone/flow"

const Body = z.object({
  phone: z.string().min(4).max(32),
  country: z.string().regex(/^[A-Za-z]{2}$/).optional(),
  locale: z.string().max(35).optional(),
  recaptcha: z.object({
    token: z.string().min(20).max(4000),
    version: z.enum(["enterprise", "v2"]).default("enterprise"),
    client: z.enum(["web", "ios", "android"]).default("web"),
  }).strict(),
  device_id: z.string().min(8).max(128).optional(),
}).strict()

/**
 * POST /sedra/customer/auth/phone/start — Core checks availability, the country allowlist, App Check
 * (X-Firebase-AppCheck) and every SMS limit, then asks Firebase to send a 6-digit code in Arabic or English.
 * Returns an opaque `verification_id` (10 minutes). ADR 0018.
 */
export const POST = route({ auth: false, limit: 10, body: Body }, async (req, b) =>
  startPhoneSignIn(req.scope, {
    phone: b.phone, country: b.country ?? null, locale: b.locale ?? null, device_id: b.device_id ?? null,
    recaptcha: b.recaptcha.version === "v2" ? { kind: "v2", token: b.recaptcha.token } : { kind: "enterprise", token: b.recaptcha.token, client: b.recaptcha.client },
  }, { ip: phoneClientIp(req as any), appCheckHeader: req.headers[APP_CHECK_HEADER] }))
