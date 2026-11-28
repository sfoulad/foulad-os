import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendError } from "../../../../../../lib/foulad/http"
import { exchangeHandoff } from "../../../../../../lib/foulad/customers"
import { storeTenant } from "../../../_tenant"
import { rateLimit } from "../../../../../../lib/foulad/rate-limit"
import { FouladError } from "../../../../../../lib/foulad/errors"

/**
 * POST /store/sedra/auth/handoff/exchange { code, code_verifier, host } (publishable key of the destination store) —
 * returns a customer token for this store. Codes are single use, host-bound and PKCE-checked.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const ip = String(req.headers["cf-connecting-ip"] ?? req.headers["x-forwarded-for"] ?? req.ip ?? "").split(",")[0]
    if (!rateLimit(`handoff-x:${ip}`, 30).allowed) throw new FouladError("rate_limited", "Too many requests")
    const { tenant } = await storeTenant(req)
    const b = (req.body ?? {}) as any
    res.setHeader("Cache-Control", "no-store")
    res.json(await exchangeHandoff(req.scope, tenant.id, String(b.code ?? ""), String(b.code_verifier ?? ""), String(b.host ?? "")))
  } catch (e) { sendError(res, e) }
}
