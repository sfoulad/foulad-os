import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendError } from "../../../../lib/foulad/http"
import { AGENT_GOVERNANCE_MODULE } from "../../../../modules/agent-governance"
import { adminActor } from "../_helpers"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  try {
    const actor = await adminActor(req)
    const status = (req.query.status as string) || "pending"
    const filter: any = { status }
    if (!actor.platformAdmin) filter.tenant_id = Object.keys(actor.memberships)
    const rows = await (req.scope as any).resolve(AGENT_GOVERNANCE_MODULE).listApprovalRequests(filter, { take: 100, order: { created_at: "DESC" } })
    res.json({ approvals: rows })
  } catch (e) {
    sendError(res, e)
  }
}
