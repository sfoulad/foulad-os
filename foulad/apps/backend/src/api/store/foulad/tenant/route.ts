import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { sendError } from "../../../../lib/foulad/http"
import { storeTenant } from "../_tenant"

/** GET /store/foulad/tenant — public storefront configuration (explicit allow-list of fields). */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const { tenant: t } = await storeTenant(req)
    const [region] = await (req.scope as any).resolve(Modules.REGION).listRegions({ currency_code: t.default_currency_code }, { take: 1 })
    res.setHeader("Cache-Control", "private, max-age=60")
    res.setHeader("Vary", "x-publishable-api-key")
    res.json({
      tenant: {
        handle: t.handle,
        name: t.name,
        default_locale: t.default_locale,
        supported_locales: t.supported_locales?.locales ?? ["en"],
        currency_code: t.default_currency_code,
        timezone: t.timezone,
        region_id: region?.id ?? null,
        theme: t.theme ?? {},
        content: t.content ?? {},
      },
    })
  } catch (e) {
    sendError(res, e)
  }
}
