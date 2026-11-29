import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { documentByLink } from "../../../../../lib/foulad/onboarding/verification"
import { sendError } from "../../../../../lib/foulad/http"

/** GET /sedra/app/verification-documents/:token — private document behind a 5-minute signed link. Never cached. */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const d = await documentByLink(req.scope, req.params.token)
    res.setHeader("Cache-Control", "private, no-store")
    res.setHeader("Content-Type", d.content_type)
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox")
    res.setHeader("Referrer-Policy", "no-referrer")
    res.setHeader("Content-Disposition", `inline; filename="${(d.filename ?? "document").replace(/[^\w.\- ]/g, "_")}"`)
    res.status(200).send(d.body)
  } catch (e) {
    sendError(res, e)
  }
}
