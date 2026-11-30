import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { storeTenant } from "../_tenant"
import { sendError } from "../../../../lib/foulad/http"
import { publicSite } from "../../../../lib/foulad/website"

/** GET /store/sedra/site?preview=<token> — the published website configuration (or the draft with a preview token). */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const { tenant } = await storeTenant(req)
    const preview = (req.query as any).preview ? String((req.query as any).preview) : undefined
    res.setHeader("Cache-Control", preview ? "no-store" : "private, max-age=60")
    // Targeted at the Sedra storefront edge cache, whose keys carry the publishable key (Vary); generic shared caches stay excluded by `private`.
    res.setHeader("Sedra-Edge-Cache-Control", preview ? "no-store" : "max-age=60")
    res.setHeader("Vary", "x-publishable-api-key")
    res.json({ site: await publicSite(req.scope, tenant.id, preview) })
  } catch (e) {
    sendError(res, e)
  }
}
