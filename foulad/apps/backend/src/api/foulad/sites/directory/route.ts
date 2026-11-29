import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendError } from "../../../../lib/foulad/http"
import { FouladError } from "../../../../lib/foulad/errors"
import { rateLimit } from "../../../../lib/foulad/rate-limit"
import { WEBSITE_MODULE } from "../../../../modules/website"
import { TENANT_MODULE } from "../../../../modules/tenant"
import { isTestBusiness } from "../../../../lib/foulad/test-business"
import { addressUrl } from "../../../../lib/foulad/website-address"

/**
 * GET /sedra/sites/directory — public list of published websites on sedra.one addresses, for the sedra.one
 * sitemap index (search engines and AI crawlers). Only active, non-test businesses with a published website.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    if (!rateLimit(`sites-directory:${req.ip ?? "?"}`, 120).allowed) throw new FouladError("rate_limited", "Too many requests")
    const sites = await (req.scope as any).resolve(WEBSITE_MODULE).listWebsites({ published_at: { $ne: null } }, { take: 5000, select: ["tenant_id", "address", "published_at", "updated_at"] })
    const ids = [...new Set(sites.map((s: any) => s.tenant_id))]
    const tenants = ids.length ? await (req.scope as any).resolve(TENANT_MODULE).listTenants({ id: ids, status: "active" }, { take: 5000 }) : []
    const ok = new Map(tenants.filter((t: any) => !isTestBusiness(t)).map((t: any) => [t.id, t]))
    res.setHeader("Cache-Control", "public, max-age=900")
    res.json({ sites: sites.filter((s: any) => s.address && ok.has(s.tenant_id)).map((s: any) => ({ url: addressUrl(s.address), sitemap: `${addressUrl(s.address)}/sitemap.xml`, updated_at: s.updated_at })) })
  } catch (e) {
    sendError(res, e)
  }
}
