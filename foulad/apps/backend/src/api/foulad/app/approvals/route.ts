import { appRoute } from "../_route"
import { AGENT_GOVERNANCE_MODULE } from "../../../../modules/agent-governance"
import { hasRole, vendorScopeIn } from "../../../../lib/foulad/authz"
import { approvalPresentation } from "../../../../lib/foulad/approval-kinds"

/** GET /foulad/app/approvals?status=pending — approvals I can decide (managers/owners; vendors see their own). */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const a = ctx!.actor
  const status = (req.query.status as string) || "pending"
  const filter: any = { status }
  if (!a.platformAdmin) filter.tenant_id = Object.keys(a.memberships)
  if (!a.platformAdmin && !filter.tenant_id.length) return { approvals: [] }
  const rows = await (req.scope as any).resolve(AGENT_GOVERNANCE_MODULE).listApprovalRequests(filter, { take: 100, order: { created_at: "DESC" } })
  const visible = rows.filter((r: any) => {
    const v = vendorScopeIn(a, r.tenant_id)
    return v ? r.vendor_id === v : true
  })
  return {
    approvals: visible.map((r: any) => ({
      id: r.id, tenant_id: r.tenant_id, vendor_id: r.vendor_id, capability: r.capability, status: r.status, preview: r.preview, reason: r.reason,
      requested_by: `${r.requested_by_type}:${r.requested_by_id}`, created_at: r.created_at, expires_at: r.expires_at, result: r.result,
      can_decide: r.status === "pending" && hasRole(a, r.tenant_id, "manager"),
      // Additive: what to show and where to open it. payment_proposal = an AI proposal; approving records it under your name.
      ...approvalPresentation(r), requested_by_type: r.requested_by_type, requested_by_id: r.requested_by_id,
    })),
  }
})
