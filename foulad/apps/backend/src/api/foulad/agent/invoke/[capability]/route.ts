import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import "../../../../../lib/foulad/capabilities"
import { actorFromApiKey } from "../../../../../lib/foulad/actor"
import { invoke } from "../../../../../lib/foulad/pipeline"
import { sendError, statusFor } from "../../../../../lib/foulad/http"

/**
 * POST /foulad/agent/invoke/:capability
 * Body: { tenant?, input?, idempotency_key?, dry_run?, reason? }
 * Used by the MCP gateway and by any integration (REST). Same pipeline either way.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const actor = await actorFromApiKey(req.scope, req.headers.authorization)
    const body = (req.body ?? {}) as any
    const channel = req.headers["x-foulad-channel"] === "mcp" ? "mcp" : "rest"
    const result = await invoke(req.scope, actor, {
      capability: req.params.capability,
      tenant: body.tenant ?? null,
      input: body.input ?? {},
      idempotency_key: body.idempotency_key ?? (req.headers["idempotency-key"] as string | undefined),
      dry_run: !!body.dry_run,
      reason: body.reason,
    }, { channel })
    res.status(statusFor(result)).json(result)
  } catch (e) {
    sendError(res, e)
  }
}
