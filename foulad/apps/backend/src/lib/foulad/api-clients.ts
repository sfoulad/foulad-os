import { z } from "zod"
import { assertNotPermanentQa } from "./onboarding/qa-permanent"
import { qaSessionMayRevoke, qaSessionTag } from "./onboarding/qa-suite-identity"
import { FouladError } from "./errors"
import { ALL_SCOPES, READ_ONLY_SCOPES, hasRole, offeredScopes, type Actor } from "./authz"
import { generateSecret } from "./keys"
import { resolveTenant } from "./pipeline"
import { TENANT_MODULE } from "../../modules/tenant"
import { merchantOnlyActor } from "./merchant-only"

type Container = any

/** Shared by the platform console (/admin/foulad/api-clients) and the Sedra app (/sedra/app/admin/api-clients). */
export const IssueApiClientBody = z.object({
  name: z.string().min(1).max(100),
  kind: z.enum(["ai_assistant", "integration"]).default("ai_assistant"),
  preset: z.enum(["read_only", "operator", "custom"]).default("read_only"),
  scopes: z.array(z.enum(ALL_SCOPES)).optional(),
  tenants: z.array(z.object({ tenant: z.string(), role: z.enum(["viewer", "operator", "manager", "owner"]) })).min(1).max(50),
  expires_in_days: z.number().int().min(1).max(365).default(90),
}).strict()

const OPERATOR_SCOPES = ALL_SCOPES.filter((s) => s !== "payments:sensitive")

export async function listApiClients(container: Container, actor: Actor, filter: { status?: "active" | "revoked" } = {}) {
  const svc = container.resolve(TENANT_MODULE)
  let clients = await svc.listApiClients(filter.status ? { status: filter.status } : {}, { take: 500, order: { created_at: "DESC" } })
  const members = await svc.listTenantMembers({ actor_type: "api_client" }, { take: 5000 })
  if (!actor.platformAdmin) {
    const mine = new Set(members.filter((m: any) => hasRole(actor, m.tenant_id, "owner")).map((m: any) => m.actor_id))
    clients = clients.filter((c: any) => mine.has(c.id))
  }
  return clients.map((c: any) => ({
    id: c.id, name: c.name, kind: c.kind, key_prefix: c.key_prefix, status: c.status, scopes: c.scopes?.scopes ?? [],
    last_used_at: c.last_used_at, expires_at: c.expires_at, created_at: c.created_at,
    tenants: members.filter((m: any) => m.actor_id === c.id).map((m: any) => ({ tenant_id: m.tenant_id, role: m.role })),
  }))
}

/**
 * Issues a credential for businesses the person OWNS by membership (they are the consenting owner, so it is active
 * at once). The secret is returned once; only its hash is stored. ADR 0015: platform administration counts for
 * nothing here; the administration console issues through api-client-consent.ts, where every key waits for the
 * owners' approval.
 */
export async function issueApiClient(container: Container, actorIn: Actor, b: z.infer<typeof IssueApiClientBody>) {
  if (actorIn.type !== "user") throw new FouladError("forbidden", "Credentials can only be issued by a person")
  const actor = merchantOnlyActor(actorIn)
  const resolved: any[] = []
  for (const t of b.tenants) {
    const tenant = await resolveTenant(container, t.tenant)
    if (!tenant || !hasRole(actor, tenant.id, "owner")) throw new FouladError("tenant_forbidden", `Not an owner of ${t.tenant}`)
    resolved.push({ tenant_id: tenant.id, role: t.role })
  }
  const scopes = offeredScopes(b.preset === "read_only" ? READ_ONLY_SCOPES : b.preset === "operator" ? OPERATOR_SCOPES : b.scopes ?? [])
  if (!scopes.length) throw new FouladError("invalid_input", "At least one scope is required")
  const secret = generateSecret(b.kind === "integration" ? "int" : "ai")
  const svc = container.resolve(TENANT_MODULE)
  const client = await svc.createApiClients({
    name: b.name, kind: b.kind, key_prefix: secret.prefix, key_hash: secret.hash,
    scopes: { scopes, ...(actor.qaSession && actor.qaSessionId ? { issued_in_qa_session: qaSessionTag(actor.qaSessionId) } : {}) },
    created_by: actor.id, expires_at: new Date(Date.now() + b.expires_in_days * 864e5),
  })
  await svc.createTenantMembers(resolved.map((r) => ({ ...r, actor_type: "api_client", actor_id: client.id })))
  return {
    api_client: { id: client.id, name: client.name, kind: client.kind, key_prefix: client.key_prefix, scopes, tenants: resolved, expires_at: client.expires_at },
    token: secret.token,
    warning: "Store this token now. It cannot be shown again.",
  }
}

/** Immediate, irreversible revocation. */
export async function revokeApiClient(container: Container, actor: Actor, id: string) {
  const svc = container.resolve(TENANT_MODULE)
  const [client] = await svc.listApiClients({ id }, { take: 1 })
  if (!client) throw new FouladError("not_found", "API client not found")
  const members = await svc.listTenantMembers({ actor_type: "api_client", actor_id: client.id })
  if (!actor.platformAdmin && !members.some((m: any) => hasRole(actor, m.tenant_id, "owner"))) throw new FouladError("not_found", "API client not found")
  // A QA session (QA secret) cannot revoke credentials of a permanent QA business, except one issued by a QA suite
  // identity (qa-sedra-suite-*) or by this same QA session. Owners signed in normally and platform admins can.
  if (actor.qaSession && !actor.platformAdmin && !(await qaSessionMayRevoke(container, actor, client))) {
    const tenants = members.length ? await svc.listTenants({ id: [...new Set(members.map((m: any) => m.tenant_id))] }, { take: members.length }) : []
    for (const t of tenants) await assertNotPermanentQa(container, t, "api_client.revoke", `user.qa:${actor.id}`)
  }
  if (client.status !== "revoked") await svc.updateApiClients({ id: client.id, status: "revoked", ...(client.scopes?.pending ? { scopes: { ...client.scopes, pending: null } } : {}) })
  // ADR 0015: every revocation is audited per business (immediate: Core checks the key on every call, MCP included).
  const { audit } = require("./admin-audit")
  for (const m of members.length ? members : [{ tenant_id: null }]) await audit(container, actor, m.tenant_id, "api_clients.revoke", "sensitive", { id: client.id, key_prefix: client.key_prefix }, { status: "revoked", previous_status: client.status })
  return { id: client.id, status: "revoked" as const }
}
