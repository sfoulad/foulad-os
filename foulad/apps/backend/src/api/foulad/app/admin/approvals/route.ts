import { appRoute } from "../../_route"
import { FouladError } from "../../../../../lib/foulad/errors"
import { resolveTenant } from "../../../../../lib/foulad/pipeline"
import { beforeFrom, limitOf, nextTimeCursor } from "../../../../../lib/foulad/paging"
import { AGENT_GOVERNANCE_MODULE } from "../../../../../modules/agent-governance"

/** GET /sedra/app/admin/approvals?status=pending|approved|rejected|expired|failed|executed&tenant=&limit=&cursor= — platform-wide, newest first. */
export const GET = appRoute({ superAdmin: true }, async (req) => {
  const q = req.query as Record<string, string | undefined>
  const limit = limitOf(q)
  const filters: any = {}
  if (q.status) filters.status = String(q.status).slice(0, 20)
  if (q.tenant) {
    const t = await resolveTenant(req.scope, q.tenant)
    if (!t) throw new FouladError("not_found", "Business not found")
    filters.tenant_id = t.id
  }
  const before = beforeFrom(q)
  if (before) filters.created_at = { $lt: before }
  const gov = (req.scope as any).resolve(AGENT_GOVERNANCE_MODULE)
  const [rows, count] = await gov.listAndCountApprovalRequests(filters, { take: limit + 1, order: { created_at: "DESC" } })
  return {
    approvals: rows.slice(0, limit).map((r: any) => ({
      id: r.id, tenant_id: r.tenant_id, vendor_id: r.vendor_id, capability: r.capability, status: r.status, reason: r.reason,
      requested_by: `${r.requested_by_type}:${r.requested_by_id}`, created_at: r.created_at, expires_at: r.expires_at, decided_at: r.decided_at ?? null,
    })),
    count,
    next_cursor: nextTimeCursor(rows, limit),
  }
})
