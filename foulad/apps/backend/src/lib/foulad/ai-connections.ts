import crypto from "crypto"
import { isPermanentQaBusiness, PERMANENT_QA_REASON } from "./onboarding/qa-permanent"
import { qaSessionMayRevoke } from "./onboarding/qa-suite-identity"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { TENANT_MODULE } from "../../modules/tenant"
import { AGENT_GOVERNANCE_MODULE } from "../../modules/agent-governance"
import { FouladError } from "./errors"
import { generateSecret } from "./keys"
import { issueApiClient, listApiClients, revokeApiClient } from "./api-clients"
import type { Actor } from "./authz"

/**
 * Connecting an AI assistant (Claude or another MCP client) to ONE business, without anyone handling a token:
 * 1. The owner creates a connection in the Sedra app (AI & Integrations) and chooses the access level.
 *    Sedra creates a scoped AI credential WITHOUT a usable key and a one-time connect code (10 minutes).
 * 2. The owner adds https://mcp.sedra.one in the assistant; the Sedra page that opens asks for the code.
 * 3. The MCP gateway redeems the code: only then is the key minted, and it goes straight into the gateway's
 *    encrypted OAuth grant. Nothing secret is stored or shown; the code itself is kept only as a hash.
 * The connection is an ordinary API client: listed, audited and revocable like any other.
 */
type C = any
/** Canonical MCP URL. https://mcp.sedra.one/mcp remains supported for existing connections. */
export const MCP_URL = "https://mcp.sedra.one"
export const ACCESS = {
  read_only: { label: { en: "Read only: reports, products, orders, website", ar: "قراءة فقط" }, preset: "read_only", role: "viewer" },
  assistant: { label: { en: "Assistant: can prepare drafts and changes; publishing, prices, refunds and payments need your approval", ar: "مساعد: يعدّ المسودات والتغييرات، والنشر والأسعار والمبالغ تحتاج موافقتك" }, preset: "operator", role: "manager" },
} as const
export type Access = keyof typeof ACCESS
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex")
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
const newCode = () => { const b = crypto.randomBytes(10); return `SDR-${[...b].slice(0, 4).map((x) => ALPHA[x % 32]).join("")}-${[...b].slice(4, 8).map((x) => ALPHA[x % 32]).join("")}` }
export const normalizeCode = (s: string) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^SDR/, "")
const CODE_TTL_MS = 10 * 60_000

export async function createConnection(c: C, actor: Actor, tenantId: string, b: { name?: string; access: Access; expires_in_days?: number }) {
  const a = ACCESS[b.access]
  const r = await issueApiClient(c, actor, { name: b.name || "AI assistant", kind: "ai_assistant", preset: a.preset as any, tenants: [{ tenant: tenantId, role: a.role as any }], expires_in_days: b.expires_in_days ?? 90 })
  // The issued key is discarded: the connection has no usable key until the code is redeemed.
  const code = newCode()
  const svc = c.resolve(TENANT_MODULE)
  const [cl] = await svc.listApiClients({ id: r.api_client.id }, { take: 1 })
  const dead = generateSecret("ai")
  await svc.updateApiClients({ id: cl.id, key_prefix: dead.prefix, key_hash: sha(crypto.randomBytes(32).toString("hex")), scopes: { ...(cl.scopes ?? {}), connect: { code_hash: sha(normalizeCode(code)), expires_at: new Date(Date.now() + CODE_TTL_MS).toISOString(), access: b.access } } })
  return {
    connection: { id: cl.id, name: cl.name, access: b.access, role: a.role, status: "waiting_for_assistant", expires_at: r.api_client.expires_at },
    connect_code: code, code_expires_at: new Date(Date.now() + CODE_TTL_MS).toISOString(), mcp_url: MCP_URL,
    steps: [
      { en: "In Claude, open Settings > Connectors > Add custom connector.", ar: "في Claude افتح الإعدادات > الموصلات > إضافة موصل مخصص." },
      { en: `Name it Sedra and paste ${MCP_URL}`, ar: `سمّه سدرة والصق ${MCP_URL}` },
      { en: "Choose Connect. On the Sedra page, enter this code.", ar: "اختر اتصال، وفي صفحة سدرة أدخل هذا الرمز." },
    ],
  }
}

/** Called by the MCP gateway only. Mints the key once; the code cannot be used again. */
export async function redeemConnectCode(c: C, code: string, clientName?: string) {
  const norm = normalizeCode(code)
  if (norm.length !== 8) throw new FouladError("unauthenticated", "Invalid connect code")
  const { rows } = await c.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(
    `select id from foulad_api_client where deleted_at is null and status = 'active' and scopes->'connect'->>'code_hash' = ? limit 1`, [sha(norm)])
  if (!rows.length) throw new FouladError("unauthenticated", "This connect code is not valid or was already used")
  const svc = c.resolve(TENANT_MODULE)
  const [cl] = await svc.listApiClients({ id: rows[0].id }, { take: 1 })
  const conn = cl.scopes?.connect
  if (!conn || new Date(conn.expires_at).getTime() < Date.now()) throw new FouladError("unauthenticated", "This connect code expired. Create a new one in the Sedra app.", { reason: "expired" })
  const secret = generateSecret("ai")
  const { connect: _c, ...rest } = cl.scopes ?? {}
  // connect: null explicitly (JSON updates merge keys), so the code can never be used again.
  await svc.updateApiClients({ id: cl.id, key_prefix: secret.prefix, key_hash: secret.hash, scopes: { ...rest, connect: null, connected: { at: new Date().toISOString(), client: require("./ai-authorization").cleanClientName(clientName), access: conn.access, method: "connect_code", identity: "unverified" } } })
  const [m] = await svc.listTenantMembers({ actor_type: "api_client", actor_id: cl.id }, { take: 1 })
  const t = m ? await svc.retrieveTenant(m.tenant_id) : null
  return { token: secret.token, api_client_id: cl.id, tenant: t ? { handle: t.handle, name: t.name } : null }
}

export async function listConnections(c: C, actor: Actor, tenantId: string) {
  const all = await listApiClients(c, actor, {})
  const svc = c.resolve(TENANT_MODULE)
  const out: any[] = []
  for (const x of all.filter((x: any) => x.kind === "ai_assistant" && x.tenants.some((m: any) => m.tenant_id === tenantId))) {
    const [raw] = await svc.listApiClients({ id: x.id }, { take: 1 })
    const pending = raw?.scopes?.connect
    out.push({
      id: x.id, name: x.name, client_name: raw?.scopes?.connected?.client ?? null, kind: raw?.scopes?.connected || pending ? "oauth" : "api_key",
      access: raw?.scopes?.connected?.access ?? pending?.access ?? null, role: x.tenants.find((m: any) => m.tenant_id === tenantId)?.role, scopes: x.scopes,
      status: x.status === "revoked" ? "revoked" : pending ? (new Date(pending.expires_at).getTime() < Date.now() ? "code_expired" : "waiting_for_assistant") : x.expires_at && new Date(x.expires_at).getTime() < Date.now() ? "expired" : "active",
      connected_at: raw?.scopes?.connected?.at ?? null, last_used_at: x.last_used_at, expires_at: x.expires_at, created_at: x.created_at,
      // Additive (OAuth login & consent): how it was authorized, by whom, and the assistant's platform.
      method: raw?.scopes?.connected?.method ?? (raw?.scopes?.connected ? "connect_code" : pending ? "connect_code" : "api_key"),
      // Records from before identity verification derived the platform from the redirect host alone: not shown.
      platform: raw?.scopes?.connected?.identity === "verified_domain" ? raw.scopes.connected.verified_platform ?? null : null, redirect_host: raw?.scopes?.connected?.redirect_host ?? null,
      // Additive: verified only for Client ID Metadata Document clients; older records count as unverified.
      identity: raw?.scopes?.connected?.identity ?? "unverified", verified_domain: raw?.scopes?.connected?.verified_domain ?? null,
      authorized_by: raw?.scopes?.connected?.authorized_by ?? null,
    })
  }
  return out
}

export async function revokeConnection(c: C, actor: Actor, tenantId: string, id: string) {
  const list = await listConnections(c, actor, tenantId)
  if (!list.some((x) => x.id === id)) throw new FouladError("not_found", "Connection not found")
  return revokeApiClient(c, actor, id)
}

export type AuthorizerChange = "member_removed" | "owner_role_removed" | "account_deleted"

/** Whether a membership change takes away the right to have authorized AI connections (owner only). */
export function losesAuthorizerRight(previousRole: string | null | undefined, next: { removed?: boolean; role?: string | null }) {
  if (next.removed) return true
  return previousRole === "owner" && next.role !== "owner"
}

/**
 * When a person leaves a business, or stops being its owner, the AI connections they authorized for that business
 * stop at once: connecting an assistant is an owner's decision, and it no longer has an owner behind it.
 * "Authorized by" is the OAuth consent's authorized_by, or the person who created the connection (connect code).
 * A connection that serves only this business is revoked; one that also serves other businesses loses only this
 * business. Audited and the remaining owners are notified. Never throws into the caller's change.
 */
export async function revokeConnectionsAuthorizedBy(c: C, tenantId: string, userId: string, reason: AuthorizerChange, actor?: Actor) {
  const out: { revoked: string[]; detached: string[]; skipped?: string[] } = { revoked: [], detached: [] }
  try {
    const svc = c.resolve(TENANT_MODULE)
    const members = await svc.listTenantMembers({ actor_type: "api_client", tenant_id: tenantId }, { take: 2000 })
    if (!members.length) return out
    const clients = await svc.listApiClients({ id: members.map((m: any) => m.actor_id), kind: "ai_assistant", status: "active" }, { take: 2000 })
    let theirs = clients.filter((cl: any) => cl.scopes?.connected?.authorized_by === userId || cl.created_by === userId)
    // A QA session changing a permanent QA business's team (member removal, role change) does not stop connections
    // others rely on: only clients issued by a QA suite identity or by this same QA session are revoked; the rest stay
    // active and are audited.
    // Real owners and platform admins keep the normal behaviour.
    if (theirs.length && actor?.qaSession && !actor.platformAdmin) {
      const [t] = await svc.listTenants({ id: tenantId }, { take: 1 })
      if (isPermanentQaBusiness(t ?? { id: tenantId })) {
        const keep: any[] = []
        const allowed: any[] = []
        for (const cl of theirs) ((await qaSessionMayRevoke(c, actor, cl)) ? allowed : keep).push(cl)
        if (keep.length) {
          out.skipped = keep.map((cl: any) => cl.id)
          await c.resolve(AGENT_GOVERNANCE_MODULE).createAuditLogs({ actor_type: "system", actor_id: `user.qa:${actor.id}`, tenant_id: tenantId, capability: "qa.permanent_business.revocation_skipped", action_class: "sensitive", status: "denied", channel: "app.qa", input_redacted: { user_id: userId, reason, handle: t?.handle ?? null, kept_active: out.skipped, why: PERMANENT_QA_REASON }, result_summary: null, duration_ms: 0 }).catch(() => undefined)
        }
        theirs = allowed
      }
    }
    for (const cl of theirs) {
      const seats = await svc.listTenantMembers({ actor_type: "api_client", actor_id: cl.id }, { take: 100 })
      const here = seats.filter((m: any) => m.tenant_id === tenantId)
      if (seats.length > here.length) {
        if (here.length) await svc.deleteTenantMembers(here.map((m: any) => m.id))
        out.detached.push(cl.id)
      } else {
        await svc.updateApiClients({ id: cl.id, status: "revoked" })
        out.revoked.push(cl.id)
      }
    }
    if (!theirs.length) return out
    await c.resolve(AGENT_GOVERNANCE_MODULE).createAuditLogs({ actor_type: "system", actor_id: "sedra", tenant_id: tenantId, capability: "ai.connections.revoke_on_access_change", action_class: "sensitive", status: "success", channel: "system", input_redacted: { user_id: userId, reason }, result_summary: out, duration_ms: 0 }).catch(() => undefined)
    const owners = await svc.listTenantMembers({ tenant_id: tenantId, actor_type: "user", role: "owner" }, { take: 20 })
    const { notifyUsers } = require("./push")
    await notifyUsers(c, owners.map((o: any) => o.actor_id).filter((id: string) => id !== userId), {
      title: "AI connections disconnected",
      body: `${theirs.length} AI connection${theirs.length > 1 ? "s" : ""} authorized by a person who no longer ${reason === "owner_role_removed" ? "owns" : "belongs to"} this business ${theirs.length > 1 ? "were" : "was"} disconnected.`,
      data: { type: "ai_connection", tenant_id: tenantId, deep_link: `sedra://business/${tenantId}/ai`, route: "business.ai" },
    }).catch(() => undefined)
  } catch (e: any) {
    // The membership change itself must not fail; the revocation failure is logged for operators.
    console.error(`[ai-connections] revoke on access change failed for tenant ${tenantId}: ${e?.message ?? e}`)
  }
  return out
}

/** What connected AI assistants did in this business (newest first). */
export async function aiActivity(c: C, tenantId: string, limit = 50) {
  const rows = await c.resolve(AGENT_GOVERNANCE_MODULE).listAuditLogs({ tenant_id: tenantId, actor_type: "api_client" }, { take: Math.min(limit, 200), order: { created_at: "DESC" } })
  return rows.map((r: any) => ({ id: r.id, at: r.created_at, actor_id: r.actor_id, capability: r.capability, action_class: r.action_class, status: r.status, channel: r.channel, summary: r.result_summary ?? null }))
}
