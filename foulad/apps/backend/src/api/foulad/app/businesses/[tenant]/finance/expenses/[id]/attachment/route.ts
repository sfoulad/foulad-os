import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { appActor } from "../../../../../../../../../lib/foulad/app-auth"
import { hasRole, vendorScopeIn, withRequestContext } from "../../../../../../../../../lib/foulad/authz"
import { resolveTenant } from "../../../../../../../../../lib/foulad/pipeline"
import { expenseAttachment } from "../../../../../../../../../lib/foulad/expenses"
import { FouladError } from "../../../../../../../../../lib/foulad/errors"
import { sendError } from "../../../../../../../../../lib/foulad/http"
import { looksLikeApiCredential } from "../../../../../../../../../lib/foulad/merchant-only"

/** GET …/finance/expenses/{id}/attachment — the receipt of an expense (managers and owners; vendor seats their own). Private, never cached. */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    if (looksLikeApiCredential(req.headers.authorization)) throw new FouladError("forbidden", "API and AI connection credentials cannot use the Sedra app API", { reason: "api_credential_not_allowed" })
    const actor = withRequestContext((await appActor(req.scope, req.headers.authorization)).actor, req.headers as any, req.query as any)
    const t = await resolveTenant(req.scope, req.params.tenant)
    if (!t || !hasRole(actor, t.id, "manager")) throw new FouladError("tenant_forbidden", "Not authorized for this business")
    const a = await expenseAttachment({ container: req.scope, tenantId: t.id, vendorId: vendorScopeIn(actor, t.id) }, req.params.id)
    res.setHeader("Cache-Control", "private, no-store")
    res.setHeader("Content-Type", a.content_type)
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("Content-Disposition", `attachment; filename="${(a.filename ?? `receipt-${req.params.id}`).replace(/[^\w.\- ]/g, "_")}"`)
    res.status(200).send(a.body)
  } catch (e) {
    sendError(res, e)
  }
}
