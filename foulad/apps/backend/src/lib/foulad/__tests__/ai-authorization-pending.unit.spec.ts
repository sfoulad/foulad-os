jest.mock("../push", () => ({ notifyUsers: jest.fn().mockResolvedValue(undefined) }))
jest.mock("../tenant-access", () => ({ tenantFor: jest.fn(async () => ({ id: "ten_a", handle: "foulad-store", name: "Foulad Store", status: "active" })), assertStaffPhone: jest.fn(async () => undefined) }))
jest.mock("../api-clients", () => {
  const actual = jest.requireActual("../api-clients")
  return { ...actual, issueApiClient: jest.fn() }
})
import { TENANT_MODULE } from "../../../modules/tenant"
import { AGENT_GOVERNANCE_MODULE } from "../../../modules/agent-governance"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { activateConnection, authorizeAssistant, AuthorizeBody, expirePendingConnections, groupKey, PENDING_TTL_MS } from "../ai-authorization"
import { listConnections } from "../ai-connections"
import { issueApiClient } from "../api-clients"
import { actorFromApiKey } from "../actor"
import { generateSecret } from "../keys"
import type { Actor } from "../authz"

/**
 * Incident 2026-11-30 (two Claude connections in Foulad Store from one tap and one retry): one authorization request
 * creates at most one connection (idempotency key), the connection stays pending (cannot authenticate) until the
 * assistant exchanges the OAuth code, a never-exchanged one expires and is audited, and a new authorization of the
 * same assistant replaces the person's earlier one by default.
 */
function fakeContainer() {
  const clients: any[] = []
  const members: any[] = [{ id: "mem_u", tenant_id: "ten_a", actor_type: "user", actor_id: "u_owner", role: "owner" }]
  let seq = 0
  const match = (row: any, f: any) => Object.entries(f).every(([k, v]) => (Array.isArray(v) ? v.includes(row[k]) : row[k] === v))
  const page = (rows: any[], o: any = {}) => rows.slice(o.skip ?? 0, o.take === undefined ? undefined : (o.skip ?? 0) + o.take)
  const tenants = {
    listTenantMembers: jest.fn(async (f: any, o?: any) => page(members.filter((m) => match(m, f)), o)),
    listApiClients: jest.fn(async (f: any, o?: any) => page(clients.filter((c) => match(c, f)), o)),
    updateApiClients: jest.fn(async (u: any) => Object.assign(clients.find((c) => c.id === u.id)!, u)),
    deleteTenantMembers: jest.fn(async () => undefined),
    listTenants: jest.fn(async () => [{ id: "ten_a", name: "Foulad Store", handle: "foulad-store" }]),
  }
  const audit = { createAuditLogs: jest.fn().mockResolvedValue({}) }
  const pg = { raw: jest.fn(async () => ({ rows: clients.filter((c) => c.status === "active" && c.scopes?.connected?.pending).map((c) => ({ id: c.id })) })) }
  ;(issueApiClient as jest.Mock).mockImplementation(async (_c: any, _a: any, b: any) => {
    seq++
    const s = generateSecret("ai")
    const id = `apic_${String(seq).padStart(3, "0")}`
    const expires_at = new Date(Date.now() + b.expires_in_days * 86400_000)
    clients.push({ id, kind: "ai_assistant", status: "active", name: b.name, created_at: new Date(Date.UTC(2026, 10, 30, 16, 44, seq)), key_prefix: s.prefix, key_hash: s.hash, expires_at, scopes: { scopes: b.scopes } })
    members.push({ id: `mem_${id}`, tenant_id: b.tenants[0].tenant, actor_type: "api_client", actor_id: id, role: b.tenants[0].role })
    return { token: s.token, api_client: { id, expires_at } }
  })
  const container = { resolve: (k: string) => (k === TENANT_MODULE ? tenants : k === AGENT_GOVERNANCE_MODULE ? audit : k === ContainerRegistrationKeys.PG_CONNECTION ? pg : null) }
  return { container, clients, members, audit }
}

const owner: Actor = { type: "user", id: "u_owner", scopes: "*", platformAdmin: false, memberships: { ten_a: "owner" } } as any
const CLAUDE = { name: "Claude", client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata", redirect_uri: "https://claude.ai/api/mcp/auth_callback" }
const consent = (extra: any = {}) => AuthorizeBody.parse({ tenant: "ten_a", access: "read_only", scopes: ["catalog:read", "orders:read"], intersect_scopes: true, client: CLAUDE, activate_on_exchange: true, ...extra })
const KEY1 = "a".repeat(64), KEY2 = "b".repeat(64)
const audits = (audit: any, capability: string) => audit.createAuditLogs.mock.calls.map((c: any) => c[0]).filter((x: any) => x.capability === capability)

describe("AI authorization: pending until the code is exchanged", () => {
  it("a consent approval is pending: its credential authenticates nowhere until activation, then works", async () => {
    const { container, clients } = fakeContainer()
    const r = await authorizeAssistant(container, owner, consent({ idempotency_key: KEY1 }))
    expect(r.connection.status).toBe("pending")
    expect(r.connection.group_key).toBe(groupKey(CLAUDE.client_id, "claude.ai"))
    await expect(actorFromApiKey(container, `Bearer ${r.token}`)).rejects.toMatchObject({ code: "unauthenticated" })
    await expect(activateConnection(container, `Bearer ${r.token}`)).resolves.toEqual({ id: r.connection.id, status: "active" })
    expect(clients[0].scopes.connected.pending).toBeNull()
    await expect(actorFromApiKey(container, `Bearer ${r.token}`)).resolves.toMatchObject({ type: "api_client", id: r.connection.id })
    // Idempotent: the token endpoint may retry.
    await expect(activateConnection(container, `Bearer ${r.token}`)).resolves.toEqual({ id: r.connection.id, status: "active" })
  })

  it("activation needs the pending credential itself", async () => {
    const { container } = fakeContainer()
    await authorizeAssistant(container, owner, consent({ idempotency_key: KEY1 }))
    await expect(activateConnection(container, undefined)).rejects.toMatchObject({ code: "unauthenticated" })
    await expect(activateConnection(container, `Bearer ${generateSecret("ai").token}`)).rejects.toMatchObject({ code: "unauthenticated" })
  })

  it("a code never exchanged: activation after the deadline is refused, and the expiry job disconnects and audits it", async () => {
    const { container, clients, audit } = fakeContainer()
    const r = await authorizeAssistant(container, owner, consent({ idempotency_key: KEY1 }))
    clients[0].scopes.connected.pending.expires_at = new Date(Date.now() - 1000).toISOString()
    await expect(activateConnection(container, `Bearer ${r.token}`)).rejects.toMatchObject({ code: "conflict" })
    expect(clients[0].status).toBe("revoked")
    expect(audits(audit, "ai.connections.pending_expired")).toHaveLength(1)

    const r2 = await authorizeAssistant(container, owner, consent({ idempotency_key: KEY2 }))
    expect(await expirePendingConnections(container, Date.now() + PENDING_TTL_MS + 1000)).toEqual({ expired: 1 })
    expect(clients.find((c) => c.id === r2.connection.id).status).toBe("revoked")
    expect(audits(audit, "ai.connections.pending_expired")).toHaveLength(2)
    // A pending one still inside its window is left alone.
    await authorizeAssistant(container, owner, consent({ idempotency_key: "c".repeat(64) }))
    expect(await expirePendingConnections(container)).toEqual({ expired: 0 })
  })
})

describe("AI authorization: one authorization request, one connection (idempotency key)", () => {
  it("the same key returns the same connection with a fresh credential while pending; never a second connection", async () => {
    const { container, clients } = fakeContainer()
    const a = await authorizeAssistant(container, owner, consent({ idempotency_key: KEY1 }))
    const b = await authorizeAssistant(container, owner, consent({ idempotency_key: KEY1 }))
    expect(b.connection.id).toBe(a.connection.id)
    expect(clients).toHaveLength(1)
    // Only the latest answer can be in the OAuth grant: the earlier credential no longer matches.
    await expect(activateConnection(container, `Bearer ${a.token}`)).rejects.toMatchObject({ code: "unauthenticated" })
    await expect(activateConnection(container, `Bearer ${b.token}`)).resolves.toMatchObject({ status: "active" })
  })

  it("after activation the same key is refused (already_authorized); still one connection", async () => {
    const { container, clients } = fakeContainer()
    const a = await authorizeAssistant(container, owner, consent({ idempotency_key: KEY1 }))
    await activateConnection(container, `Bearer ${a.token}`)
    await expect(authorizeAssistant(container, owner, consent({ idempotency_key: KEY1 }))).rejects.toMatchObject({ code: "conflict", details: { reason: "already_authorized" } })
    expect(clients.filter((c) => c.status === "active")).toHaveLength(1)
  })

  it("rejects malformed keys", () => {
    expect(AuthorizeBody.safeParse({ tenant: "ten_a", access: "read_only", client: {}, idempotency_key: "short" }).success).toBe(false)
    expect(AuthorizeBody.safeParse({ tenant: "ten_a", access: "read_only", client: {}, connection_mode: "both" }).success).toBe(false)
  })
})

describe("AI authorization: replace by default, add only by choice", () => {
  it("16:45 regression: a second authorization of the same assistant replaces the first by default, when it activates", async () => {
    const { container, clients, audit } = fakeContainer()
    const first = await authorizeAssistant(container, owner, consent({ idempotency_key: KEY1 }))
    await activateConnection(container, `Bearer ${first.token}`)
    // The gateway's earlier form sent no replace choice at all (the box was unticked): Core's default is replace now.
    const second = await authorizeAssistant(container, owner, consent({ idempotency_key: KEY2 }))
    expect(clients.find((c) => c.id === first.connection.id).status).toBe("active") // not before the new one works
    await activateConnection(container, `Bearer ${second.token}`)
    expect(clients.find((c) => c.id === first.connection.id).status).toBe("revoked")
    expect(clients.find((c) => c.id === second.connection.id).status).toBe("active")
    expect(audits(audit, "ai.connections.revoke")[0]).toMatchObject({ status: "success", input_redacted: { id: first.connection.id, reason: "replaced", replaced_by: second.connection.id } })
  })

  it("add keeps the earlier connection", async () => {
    const { container, clients } = fakeContainer()
    const first = await authorizeAssistant(container, owner, consent({ idempotency_key: KEY1 }))
    await activateConnection(container, `Bearer ${first.token}`)
    const second = await authorizeAssistant(container, owner, consent({ idempotency_key: KEY2, connection_mode: "add" }))
    await activateConnection(container, `Bearer ${second.token}`)
    expect(clients.filter((c) => c.status === "active").map((c) => c.id)).toEqual([first.connection.id, second.connection.id])
  })

  it("replace touches only the same assistant (client_id and redirect host), never another app", async () => {
    const { container, clients } = fakeContainer()
    const other = await authorizeAssistant(container, owner, consent({ idempotency_key: KEY1, client: { name: "Claude", client_id: "dcr_random_client", redirect_uri: "https://claude.ai/api/mcp/auth_callback" } }))
    await activateConnection(container, `Bearer ${other.token}`)
    const claude = await authorizeAssistant(container, owner, consent({ idempotency_key: KEY2 }))
    await activateConnection(container, `Bearer ${claude.token}`)
    expect(clients.find((c) => c.id === other.connection.id).status).toBe("active")
  })

  it("a direct call without activate_on_exchange is active at once (connect flows that do not use the OAuth code)", async () => {
    const { container } = fakeContainer()
    const r = await authorizeAssistant(container, owner, AuthorizeBody.parse({ tenant: "ten_a", access: "read_only", client: { name: "QA assistant" } }))
    expect(r.connection.status).toBe("active")
    await expect(actorFromApiKey(container, `Bearer ${r.token}`)).resolves.toMatchObject({ id: r.connection.id })
  })
})

describe("connections list: Sedra for iOS (builds 12, 13) compatibility", () => {
  const OPTIONAL_STRINGS = ["name", "client_name", "kind", "access", "role", "connected_at", "last_used_at", "expires_at", "created_at", "platform", "identity", "verified_domain", "metadata_host"]
  /** The strict shape the app decodes: id/status required strings; the listed optionals string or null. */
  const decode = (x: any) => {
    if (typeof x.id !== "string" || typeof x.status !== "string") throw new Error(`id/status: ${JSON.stringify(x)}`)
    for (const k of OPTIONAL_STRINGS) if (x[k] !== undefined && x[k] !== null && typeof x[k] !== "string") throw new Error(`${k} is ${typeof x[k]}`)
    for (const d of ["connected_at", "last_used_at", "expires_at", "created_at"]) if (typeof x[d] === "string" && Number.isNaN(Date.parse(x[d]))) throw new Error(`${d} is not ISO`)
    return x
  }

  it("decodes strictly; pending shows as waiting_for_assistant; richer data only under new keys", async () => {
    const { container } = fakeContainer()
    const active = await authorizeAssistant(container, owner, consent({ idempotency_key: KEY1 }))
    await activateConnection(container, `Bearer ${active.token}`)
    await authorizeAssistant(container, owner, consent({ idempotency_key: KEY2, connection_mode: "add" }))
    const list = JSON.parse(JSON.stringify({ connections: await listConnections(container, owner, "ten_a") })).connections
    list.forEach(decode)
    const byStatus = Object.fromEntries(list.map((x: any) => [x.status, x]))
    expect(Object.keys(byStatus).sort()).toEqual(["active", "waiting_for_assistant"])
    expect(byStatus.waiting_for_assistant).toMatchObject({ lifecycle: "pending", access: "read_only" })
    expect(byStatus.active).toMatchObject({
      lifecycle: "active", access: "read_only", kind: "oauth", method: "oauth_login", authorized_by: "u_owner", authorized_by_me: true,
      group_key: groupKey(CLAUDE.client_id, "claude.ai"),
      access_detail: { key: "read_only", role: "viewer", label: { en: expect.any(String), ar: expect.any(String) } },
    })
    expect(byStatus.active.permissions).toEqual([
      { scope: "catalog:read", en: expect.any(String), ar: expect.any(String), group: "catalog" },
      { scope: "orders:read", en: expect.any(String), ar: expect.any(String), group: "orders" },
    ])
    expect(byStatus.active.group_key).toBe(byStatus.waiting_for_assistant.group_key)
  })
})
