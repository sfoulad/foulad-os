import type { MedusaRequest } from "@medusajs/framework/http"
import { route } from "../../../_lib"
import { defaultPhoneCountry } from "../../../../../../lib/foulad/shopper-phone/countries"
import { phoneConfig } from "../../../../../../lib/foulad/shopper-phone/flow"
import { refreshPhoneSmsSnapshot } from "../../../../../../lib/foulad/shopper-phone/settings"

const q = (req: MedusaRequest, k: string) => { const v = (req.query as any)?.[k]; return typeof v === "string" ? v.slice(0, 40) : null }

/**
 * GET /sedra/customer/auth/phone/config?country=&region=&locale= — what a client needs to show the phone field:
 * `status` (off | test_only | production; show phone to shoppers only for production), supported countries with
 * dial codes and en/ar names, the preselected country (explicit choice, storefront region, device locale,
 * Accept-Language, else BH), the reCAPTCHA Enterprise site key and the App Check requirement. Public, no store key.
 */
export const GET = route({ auth: false, limit: 60 }, async (req) => {
  await refreshPhoneSmsSnapshot(req.scope)
  const country = defaultPhoneCountry({ country: q(req, "country"), region: q(req, "region"), locale: q(req, "locale"), acceptLanguage: String(req.headers["accept-language"] ?? "").slice(0, 200) })
  return phoneConfig(req.scope, { country })
})
