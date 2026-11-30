import { appRoute } from "../../_route"
import { salesByBusiness, operationsByChannel } from "../../../../../lib/foulad/analytics"
import { legacyUsage } from "../../../../../lib/foulad/legacy"
import { TENANT_MODULE } from "../../../../../modules/tenant"
import { AGENT_GOVERNANCE_MODULE } from "../../../../../modules/agent-governance"
import { DEVICE_MODULE } from "../../../../../modules/device"
import { APP_ACCESS_MODULE } from "../../../../../modules/app-access"
import { isTestBusiness } from "../../../../../lib/foulad/test-business"

const countBy = (rows: any[], key: string) => rows.reduce((m: Record<string, number>, r) => ((m[r[key] ?? "unknown"] = (m[r[key] ?? "unknown"] ?? 0) + 1), m), {})

/**
 * GET /sedra/app/admin/overview — one aggregated platform summary for the super-admin home (super admin).
 * Optional ?days=7|30|90 for the sales window (default 30).
 */
export const GET = appRoute({ superAdmin: true, limit: 60 }, async (req) => {
  const days = [7, 30, 90].includes(Number((req.query as any)?.days)) ? Number((req.query as any).days) : 30
  const s = req.scope as any
  const tenants = s.resolve(TENANT_MODULE), gov = s.resolve(AGENT_GOVERNANCE_MODULE), devices = s.resolve(DEVICE_MODULE), access = s.resolve(APP_ACCESS_MODULE)
  const since24h = new Date(Date.now() - 864e5)
  const [allTenants, clients, devs, jobs] = await Promise.all([
    tenants.listTenants({}, { take: 10000, select: ["id", "handle", "status", "mode", "settings"] }),
    tenants.listApiClients({}, { take: 5000, select: ["id", "status", "kind", "last_used_at"] }),
    devices.listDevices({}, { take: 5000 }),
    gov.listJobRuns({}, { take: 50 }),
  ])
  const [, pendingApprovals] = await gov.listAndCountApprovalRequests({ status: "pending" }, { take: 1 })
  const [, pendingApplications] = await access.listAndCountVendorApplications({ status: "pending" }, { take: 1 })
  const salesFrom = new Date(Date.now() - days * 864e5)
  const [ops, recent, byBusiness] = await Promise.all([
    operationsByChannel(req.scope, since24h),
    gov.listAuditLogs({}, { take: 50, order: { created_at: "DESC" } }),
    salesByBusiness(req.scope, { from: salesFrom, to: new Date() }),
  ])
  // Merchant counts exclude internal test businesses (QA fixtures); they are reported apart. So do the AI
  // credentials and devices that belong only to test businesses (QA operator credentials, the QA vending machine).
  const realTenants = allTenants.filter((t: any) => !isTestBusiness(t))
  const testIds = new Set(allTenants.filter((t: any) => isTestBusiness(t)).map((t: any) => t.id))
  const clientSeats = clients.length ? await tenants.listTenantMembers({ actor_type: "api_client", actor_id: clients.map((c: any) => c.id) }, { take: 20000, select: ["actor_id", "tenant_id"] }) : []
  const seatsOf = (id: string) => clientSeats.filter((m: any) => m.actor_id === id)
  const isTestClient = (c: any) => { const seats = seatsOf(c.id); return seats.length > 0 && seats.every((m: any) => testIds.has(m.tenant_id)) }
  const realClients = clients.filter((c: any) => !isTestClient(c))
  const realDevs = devs.filter((d: any) => !testIds.has(d.tenant_id))
  const calls24h = ops.reduce((n: number, r: any) => n + r.calls, 0)
  const problems24h = ops.filter((r: any) => r.status === "failed" || r.status === "denied").reduce((n: number, r: any) => n + r.calls, 0)
  return {
    generated_at: new Date().toISOString(),
    businesses: { total: realTenants.length, by_status: countBy(realTenants, "status"), by_mode: countBy(realTenants, "mode"), test_businesses: allTenants.length - realTenants.length },
    waiting_list: { pending: pendingApplications },
    approvals: { pending: pendingApprovals },
    ai_and_integrations: {
      active: realClients.filter((c: any) => c.status === "active").length,
      revoked: realClients.filter((c: any) => c.status !== "active").length,
      used_last_24h: realClients.filter((c: any) => c.last_used_at && new Date(c.last_used_at) >= since24h).length,
      by_kind: countBy(realClients.filter((c: any) => c.status === "active"), "kind"),
      test_credentials: clients.length - realClients.length,
    },
    devices: {
      total: realDevs.length, by_status: countBy(realDevs, "status"),
      seen_last_24h: realDevs.filter((d: any) => d.last_seen_at && new Date(d.last_seen_at) >= since24h).length,
      test_devices: devs.length - realDevs.length,
    },
    operations_24h: { calls: calls24h, failed_or_denied: problems24h, by_channel_and_status: ops },
    sales: {
      days, from: salesFrom.toISOString(),
      note: "Merchant sales (GMV), not Sedra revenue. Amounts are decimal strings.",
      by_business: byBusiness,
    },
    jobs: jobs.map((j: any) => ({ name: j.name, status: j.status, last_finished_at: j.last_finished_at })),
    recent_activity: recent.filter((a: any) => !testIds.has(a.tenant_id) && !String(a.channel ?? "").endsWith(".qa")).slice(0, 10).map((a: any) => ({ id: a.id, at: a.created_at, actor_type: a.actor_type, tenant_id: a.tenant_id, capability: a.capability, status: a.status, channel: a.channel })),
    legacy_api_usage: legacyUsage(),
  }
})
