import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import "../../../../../lib/foulad/capabilities"
import { appActor } from "../../../../../lib/foulad/app-auth"
import { withRequestContext } from "../../../../../lib/foulad/authz"
import { invoke } from "../../../../../lib/foulad/pipeline"
import { sendError, statusFor } from "../../../../../lib/foulad/http"

/**
 * POST /foulad/app/invoke/:capability { tenant, input, idempotency_key, dry_run, reason }
 * The app runs the same governed capabilities as AI assistants, as a human (role-checked, audited).
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const actor = withRequestContext((await appActor(req.scope, req.headers.authorization)).actor, req.headers as any, req.query as any)
    const b = (req.body ?? {}) as any
    const r = await invoke(req.scope, actor, { capability: req.params.capability, tenant: b.tenant, input: b.input, idempotency_key: b.idempotency_key ?? (req.headers["idempotency-key"] as string), dry_run: b.dry_run, reason: b.reason }, { channel: "app" })
    res.setHeader("Cache-Control", "no-store")
    res.status(statusFor(r)).json(r)
  } catch (e) {
    sendError(res, e)
  }
}
