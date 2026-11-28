import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { appRoute } from "../../_route"
import { TENANT_MODULE } from "../../../../../modules/tenant"

/**
 * GET /sedra/app/admin/mcp?days=1|7|30 — MCP and AI governance: credentials, usage by credential and channel,
 * denials and pending approvals they created. One aggregate query; no per-business loops.
 */
export const GET = appRoute({ superAdmin: true, limit: 60 }, async (req) => {
  const days = [1, 7, 30].includes(Number((req.query as any).days)) ? Number((req.query as any).days) : 7
  const since = new Date(Date.now() - days * 864e5)
  const s = req.scope as any
  const clients = await s.resolve(TENANT_MODULE).listApiClients({}, { take: 1000, order: { created_at: "DESC" } })
  const { rows } = await s.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(
    `select actor_id, channel, status, count(*)::int as calls, max(created_at) as last_call
       from foulad_audit_log where deleted_at is null and actor_type = 'api_client' and created_at >= ?
      group by 1, 2, 3`,
    [since.toISOString()]
  )
  const usage = (id: string) => rows.filter((r: any) => r.actor_id === id)
  return {
    endpoint: "https://mcp.sedra.one/mcp",
    window_days: days,
    credentials: clients.map((c: any) => {
      const u = usage(c.id)
      const sum = (f: (r: any) => boolean) => u.filter(f).reduce((n: number, r: any) => n + r.calls, 0)
      return {
        id: c.id, name: c.name, kind: c.kind, status: c.status, key_prefix: c.key_prefix, scopes: c.scopes?.scopes ?? [],
        expires_at: c.expires_at, last_used_at: c.last_used_at,
        calls: { total: sum(() => true), via_mcp: sum((r) => r.channel === "mcp"), denied: sum((r) => r.status === "denied"), failed: sum((r) => r.status === "failed"), approvals_requested: sum((r) => r.status === "pending_approval") },
      }
    }),
  }
})
