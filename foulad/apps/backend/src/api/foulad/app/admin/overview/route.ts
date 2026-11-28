import { appRoute } from "../../_route"
import "../../../../../lib/foulad/capabilities"
import { invoke } from "../../../../../lib/foulad/pipeline"
import { legacyUsage } from "../../../../../lib/foulad/legacy"
import { TENANT_MODULE } from "../../../../../modules/tenant"
import { AGENT_GOVERNANCE_MODULE } from "../../../../../modules/agent-governance"
import { DEVICE_MODULE } from "../../../../../modules/device"
import { APP_ACCESS_MODULE } from "../../../../../modules/app-access"

const countBy = (rows: any[], key: string) => rows.reduce((m: Record<string, number>, r) => ((m[r[key] ?? "unknown"] = (m[r[key] ?? "unknown"] ?? 0) + 1), m), {})

/**
 * GET /sedra/app/admin/overview — one aggregated platform summary for the super-admin home (super admin).
 * Optional ?days=7|30|90 for the sales window (default 30).
 */
export const GET = appRoute({ superAdmin: true, limit: 60 }, async (req, _b, ctx) => {
  const days = [7, 30, 90].includes(Number((req.query as any)?.days)) ? Number((req.query as any).days) : 30
  const s = req.scope as any
  const tenants = s.resolve(TENANT_MODULE), gov = s.resolve(AGENT_GOVERNANCE_MODULE), devices = s.resolve(DEVICE_MODULE), access = s.resolve(APP_ACCESS_MODULE)
  const since24h = new Date(Date.now() - 864e5)
  const [allTenants, clients, devs, jobs] = await Promise.all([
    tenants.listTenants({}, { take: 10000, select: ["id", "status", "mode"] }),
    tenants.listApiClients({}, { take: 5000, select: ["id", "status", "kind", "last_used_at"] }),
    devices.listDevices({}, { take: 5000 }),
    gov.listJobRuns({}, { take: 50 }),
  ])
  const [, pendingApprovals] = await gov.listAndCountApprovalRequests({ status: "pending" }, { take: 1 })
  const [, pendingApplications] = await access.listAndCountVendorApplications({ status: "pending" }, { take: 1 })
  const [, problems24h] = await gov.listAndCountAuditLogs({ status: ["failed", "denied"], created_at: { $gte: since24h } }, { take: 1 })
  const [, calls24h] = await gov.listAndCountAuditLogs({ created_at: { $gte: since24h } }, { take: 1 })
  const recent = await gov.listAuditLogs({}, { take: 10, order: { created_at: "DESC" } })
  const sales = await invoke(req.scope, ctx!.actor, { capability: "reports.compare_businesses", input: { from: new Date(Date.now() - days * 864e5).toISOString() } }, { channel: "app" })
  return {
    generated_at: new Date().toISOString(),
    businesses: { total: allTenants.length, by_status: countBy(allTenants, "status"), by_mode: countBy(allTenants, "mode") },
    waiting_list: { pending: pendingApplications },
    approvals: { pending: pendingApprovals },
    ai_and_integrations: {
      active: clients.filter((c: any) => c.status === "active").length,
      revoked: clients.filter((c: any) => c.status !== "active").length,
      used_last_24h: clients.filter((c: any) => c.last_used_at && new Date(c.last_used_at) >= since24h).length,
      by_kind: countBy(clients.filter((c: any) => c.status === "active"), "kind"),
    },
    devices: {
      total: devs.length, by_status: countBy(devs, "status"),
      seen_last_24h: devs.filter((d: any) => d.last_seen_at && new Date(d.last_seen_at) >= since24h).length,
    },
    operations_24h: { calls: calls24h, failed_or_denied: problems24h },
    sales: { days, ...(sales.ok ? (sales.data as any) : { error: sales.error }) },
    jobs: jobs.map((j: any) => ({ name: j.name, status: j.status, last_finished_at: j.last_finished_at })),
    recent_activity: recent.map((a: any) => ({ id: a.id, at: a.created_at, actor_type: a.actor_type, tenant_id: a.tenant_id, capability: a.capability, status: a.status, channel: a.channel })),
    legacy_api_usage: legacyUsage(),
  }
})
