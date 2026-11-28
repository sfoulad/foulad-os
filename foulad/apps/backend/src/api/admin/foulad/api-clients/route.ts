import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "zod"
import { sendError } from "../../../../lib/foulad/http"
import { FouladError } from "../../../../lib/foulad/errors"
import { ALL_SCOPES, READ_ONLY_SCOPES, hasRole } from "../../../../lib/foulad/authz"
import { generateSecret } from "../../../../lib/foulad/keys"
import { resolveTenant } from "../../../../lib/foulad/pipeline"
import { TENANT_MODULE } from "../../../../modules/tenant"
import { adminActor } from "../_helpers"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  try {
    const actor = await adminActor(req)
    const svc = (req.scope as any).resolve(TENANT_MODULE)
    let clients = await svc.listApiClients({}, { take: 200, order: { created_at: "DESC" } })
    const members = await svc.listTenantMembers({ actor_type: "api_client" }, { take: 2000 })
    if (!actor.platformAdmin) {
      const mine = new Set(members.filter((m: any) => hasRole(actor, m.tenant_id, "owner")).map((m: any) => m.actor_id))
      clients = clients.filter((c: any) => mine.has(c.id))
    }
    res.json({
      api_clients: clients.map((c: any) => ({
        id: c.id, name: c.name, kind: c.kind, key_prefix: c.key_prefix, status: c.status, scopes: c.scopes?.scopes ?? [],
        last_used_at: c.last_used_at, expires_at: c.expires_at, created_at: c.created_at,
        tenants: members.filter((m: any) => m.actor_id === c.id).map((m: any) => ({ tenant_id: m.tenant_id, role: m.role })),
      })),
    })
  } catch (e) {
    sendError(res, e)
  }
}

const Body = z.object({
  name: z.string().min(1).max(100),
  kind: z.enum(["ai_assistant", "integration"]).default("ai_assistant"),
  preset: z.enum(["read_only", "operator", "custom"]).default("read_only"),
  scopes: z.array(z.enum(ALL_SCOPES)).optional(),
  tenants: z.array(z.object({ tenant: z.string(), role: z.enum(["viewer", "operator", "manager", "owner"]) })).min(1).max(50),
  expires_in_days: z.number().int().min(1).max(365).default(90),
}).strict()

const OPERATOR_SCOPES = ALL_SCOPES.filter((s) => s !== "payments:sensitive")

/**
 * POST /admin/foulad/api-clients — issue a credential for an external AI assistant
 * or integration. The secret is returned ONCE and never stored in plain text.
 * Only owners of every listed tenant (or platform admins) may issue it.
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  try {
    const actor = await adminActor(req)
    const parsed = Body.safeParse(req.body)
    if (!parsed.success) throw new FouladError("invalid_input", "Invalid API client", z.treeifyError(parsed.error))
    const b = parsed.data
    const resolved: any[] = []
    for (const t of b.tenants) {
      const tenant = await resolveTenant(req.scope, t.tenant)
      if (!tenant || !hasRole(actor, tenant.id, "owner")) throw new FouladError("tenant_forbidden", `Not an owner of ${t.tenant}`)
      resolved.push({ tenant_id: tenant.id, role: t.role })
    }
    const scopes = b.preset === "read_only" ? READ_ONLY_SCOPES : b.preset === "operator" ? OPERATOR_SCOPES : b.scopes ?? []
    const secret = generateSecret(b.kind === "integration" ? "fos_int" : "fos_ai")
    const svc = (req.scope as any).resolve(TENANT_MODULE)
    const client = await svc.createApiClients({
      name: b.name, kind: b.kind, key_prefix: secret.prefix, key_hash: secret.hash, scopes: { scopes },
      created_by: actor.id, expires_at: new Date(Date.now() + b.expires_in_days * 864e5),
    })
    await svc.createTenantMembers(resolved.map((r) => ({ ...r, actor_type: "api_client", actor_id: client.id })))
    res.status(201).json({ api_client: { id: client.id, name: client.name, key_prefix: client.key_prefix, scopes, tenants: resolved, expires_at: client.expires_at }, token: secret.token, warning: "Store this token now. It cannot be shown again." })
  } catch (e) {
    sendError(res, e)
  }
}
