import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendError } from "../../../../lib/foulad/http"
import { AGENT_GOVERNANCE_MODULE } from "../../../../modules/agent-governance"
import { adminActor } from "../_helpers"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  try {
    const actor = await adminActor(req)
    const filter: any = {}
    if (req.query.tenant_id) filter.tenant_id = req.query.tenant_id
    if (req.query.actor_type) filter.actor_type = req.query.actor_type
    if (!actor.platformAdmin) {
      const mine = Object.entries(actor.memberships).filter(([, r]) => r === "manager" || r === "owner").map(([t]) => t)
      filter.tenant_id = filter.tenant_id && mine.includes(filter.tenant_id) ? filter.tenant_id : mine
    }
    const [rows, count] = await (req.scope as any).resolve(AGENT_GOVERNANCE_MODULE).listAndCountAuditLogs(filter, { take: Math.min(Number(req.query.limit) || 50, 200), skip: Number(req.query.offset) || 0, order: { created_at: "DESC" } })
    res.json({ audit_logs: rows, count })
  } catch (e) {
    sendError(res, e)
  }
}
