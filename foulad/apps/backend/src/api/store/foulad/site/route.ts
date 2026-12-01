import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { storeTenant } from "../_tenant"
import { sendError } from "../../../../lib/foulad/http"
import { publicSite } from "../../../../lib/foulad/website"
import { featureEnabled } from "../../../../lib/foulad/feature-flags"
import { previewCampaign, publicCampaign } from "../../../../lib/foulad/campaigns"

/**
 * GET /store/sedra/site?preview=<token> — the published website configuration (or the draft with a preview token).
 * Additive (D5, SEDRA_CAMPAIGNS on): `site.campaign` is the campaign overlay live now ({ id, overlay, on_accent,
 * starts_at, ends_at, limits } or null), checked at read time so it starts and ends on time even if the job is late;
 * `?campaign_preview=<token>` shows one campaign's overlay whatever its dates (no-store). Flag off: no field.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const { tenant } = await storeTenant(req)
    const preview = (req.query as any).preview ? String((req.query as any).preview) : undefined
    const campaigns = featureEnabled("campaigns")
    const campaignPreview = campaigns && (req.query as any).campaign_preview ? String((req.query as any).campaign_preview) : undefined
    const noStore = !!(preview || campaignPreview)
    res.setHeader("Cache-Control", noStore ? "no-store" : "private, max-age=60")
    // Targeted at the Sedra storefront edge cache, whose keys carry the publishable key (Vary); generic shared caches stay excluded by `private`.
    res.setHeader("Sedra-Edge-Cache-Control", noStore ? "no-store" : "max-age=60")
    res.setHeader("Vary", "x-publishable-api-key")
    const site: any = await publicSite(req.scope, tenant.id, preview)
    if (campaigns) site.campaign = campaignPreview ? await previewCampaign(req.scope, tenant.id, campaignPreview) : await publicCampaign(req.scope, tenant.id)
    res.json({ site })
  } catch (e) {
    sendError(res, e)
  }
}
