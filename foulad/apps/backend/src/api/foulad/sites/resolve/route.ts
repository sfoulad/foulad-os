import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { sendError } from "../../../../lib/foulad/http"
import { FouladError } from "../../../../lib/foulad/errors"
import { rateLimit } from "../../../../lib/foulad/rate-limit"
import { TenantScope } from "../../../../lib/foulad/scope"
import { WEBSITE_MODULE } from "../../../../modules/website"
import { TENANT_MODULE } from "../../../../modules/tenant"
import { isTestBusiness } from "../../../../lib/foulad/test-business"

/**
 * GET /sedra/sites/resolve?host=<hostname> — which business a verified website hostname belongs to, for the
 * Sedra sites worker. Returns only public data (handle and the storefront's publishable key, which is public
 * by design). Unverified, removed or unknown hostnames return 404.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    if (!rateLimit(`sites-resolve:${req.ip ?? "?"}`, 600).allowed) throw new FouladError("rate_limited", "Too many requests")
    const host = String((req.query as any).host ?? "").trim().toLowerCase().replace(/\.$/, "")
    if (!/^[a-z0-9.-]{4,253}$/.test(host)) throw new FouladError("invalid_input", "host is required")
    const [d] = await (req.scope as any).resolve(WEBSITE_MODULE).listDomains({ hostname: host, status: ["verified", "provisioning", "active"] }, { take: 1 })
    if (!d) throw new FouladError("not_found", "Unknown hostname")
    const t = await (req.scope as any).resolve(TENANT_MODULE).retrieveTenant(d.tenant_id)
    // Internal test businesses are never served to the public.
    if (t.status !== "active" || isTestBusiness(t)) throw new FouladError("not_found", "Unknown hostname")
    const keyIds = await TenantScope.publishableKeyIds(req.scope, t.id)
    const keys = keyIds.length ? await (req.scope as any).resolve(Modules.API_KEY).listApiKeys({ id: keyIds, type: "publishable", revoked_at: null }, { take: 1 }) : []
    if (!keys.length) throw new FouladError("not_found", "Unknown hostname")
    const [primary] = await (req.scope as any).resolve(WEBSITE_MODULE).listDomains({ tenant_id: t.id, is_primary: true, status: { $ne: "removed" } }, { take: 1 })
    res.setHeader("Cache-Control", "public, max-age=60")
    res.json({ host, business: t.handle, publishable_key: keys[0].token, primary_host: primary?.hostname ?? null })
  } catch (e) {
    sendError(res, e)
  }
}
