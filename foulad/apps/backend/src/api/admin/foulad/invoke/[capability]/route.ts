import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import "../../../../../lib/foulad/capabilities"
import { sendError, statusFor } from "../../../../../lib/foulad/http"
import { invoke } from "../../../../../lib/foulad/pipeline"
import { adminActor } from "../../_helpers"

/** POST /admin/foulad/invoke/:capability — humans use the same governed capabilities as agents. */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  try {
    const actor = await adminActor(req)
    const b = (req.body ?? {}) as any
    const r = await invoke(req.scope, actor, { capability: req.params.capability, tenant: b.tenant, input: b.input, idempotency_key: b.idempotency_key, dry_run: b.dry_run, reason: b.reason }, { channel: "admin" })
    res.status(statusFor(r)).json(r)
  } catch (e) {
    sendError(res, e)
  }
}
