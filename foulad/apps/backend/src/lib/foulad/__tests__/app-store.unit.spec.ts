jest.mock("../scope", () => ({ TenantScope: {}, tenantCategoryIds: jest.fn(), scopedProductIds: jest.fn(), assertScopedProduct: jest.fn(), assertScopedOrder: jest.fn(), vendorOrderShares: jest.fn(), vendorProductIds: jest.fn() }))
jest.mock("../api-clients", () => ({
  issueApiClient: jest.fn(async (c: any, _actor: any, b: any) => {
    const t = c.resolve("foulad_tenant")
    const cl = await t.createApiClients({ name: b.name, kind: b.kind, key_prefix: `sdr_int_${Math.random().toString(16).slice(2, 14)}`, key_hash: "h", scopes: { scopes: b.scopes }, status: "active" })
    await t.createTenantMembers(b.tenants.map((x: any) => ({ tenant_id: x.tenant, role: x.role, actor_type: "api_client", actor_id: cl.id })))
    return { api_client: { id: cl.id }, token: "discarded" }
  }),
}))

import fs from "fs"
import path from "path"
import { AppManifest, manifestIssues, manifestJsonSchema, validateConfig, validateManifest, GRANTABLE_SCOPES } from "../app-store/manifest"
import { FIRST_PARTY_APPS } from "../app-store/catalog"
import { APP_EVENTS } from "../app-store/events"
import { MAX_ATTEMPTS, assertDeliverableUrl, nextAttemptAt, signPayload, verifySignature } from "../app-store/webhooks"
import * as A from "../app-store/installations"
import { listCapabilities, describeCapability } from "../capabilities"
import type { Actor } from "../authz"

/* ------------------------------------------------------------------------------------------- fakes */

const plural = (n: string) => (n.endsWith("y") ? `${n.slice(0, -1)}ies` : `${n}s`)
function fakeService(models: string[]) {
  const tables: Record<string, any[]> = {}
  let seq = 0
  const match = (row: any, f: any) => Object.entries(f ?? {}).every(([k, v]) => {
    if (Array.isArray(v)) return v.includes(row[k])
    if (v && typeof v === "object" && !(v instanceof Date)) {
      const o: any = v
      if ("$lte" in o) return row[k] !== null && new Date(row[k]).getTime() <= new Date(o.$lte).getTime()
      if ("$lt" in o) return row[k] !== null && new Date(row[k]).getTime() < new Date(o.$lt).getTime()
    }
    return (row[k] ?? null) === (v ?? null)
  })
  const svc: any = { tables }
  for (const m of models) {
    const t = (tables[m] = [] as any[])
    const P = plural(m)
    svc[`list${P}`] = async (f: any = {}, o: any = {}) => {
      let rows = t.filter((r) => !r.deleted_at && match(r, f))
      const ord = o.order && Object.entries(o.order)[0]
      if (ord) rows = [...rows].sort((a, b) => (a[ord[0]] > b[ord[0]] ? 1 : -1) * (ord[1] === "DESC" ? -1 : 1))
      return rows.slice(0, o.take ?? 1e9).map((r) => ({ ...r }))
    }
    const createOne = (d: any) => { const r = { id: `${m.toLowerCase()}_${++seq}`, created_at: new Date(Date.now() + seq), updated_at: new Date(), deleted_at: null, ...d }; t.push(r); return { ...r } }
    svc[`create${P}`] = async (d: any) => (Array.isArray(d) ? d.map(createOne) : createOne(d))
    const updOne = (d: any) => { const r = t.find((x) => x.id === d.id); if (!r) throw new Error(`no ${m} ${d.id}`); Object.assign(r, d, { updated_at: new Date() }); return { ...r } }
    svc[`update${P}`] = async (d: any) => (Array.isArray(d) ? d.map(updOne) : updOne(d))
    svc[`softDelete${P}`] = async (ids: string[]) => { for (const r of t) if (ids.includes(r.id)) r.deleted_at = new Date() }
    svc[`delete${P}`] = async (ids: string[]) => { for (const id of ids) { const i = t.findIndex((x) => x.id === id); if (i >= 0) t.splice(i, 1) } }
  }
  return svc
}

function world() {
  const reg = fakeService(["App", "AppVersion", "AppInstallation", "AppGrant", "AppCredential", "AppWebhook", "AppDelivery", "AppInstallationEvent"])
  const ten = fakeService(["Tenant", "ApiClient", "TenantMember"])
  ten.tables.Tenant.push({ id: "ten_a", handle: "shop-a", settings: { country_code: "BH" } }, { id: "ten_b", handle: "shop-b", settings: {} })
  const c = { resolve: (k: string) => (k === "foulad_app_registry" ? reg : k === "foulad_tenant" ? ten : { error: () => undefined }) }
  return { c, reg, ten }
}

const owner = (tenant = "ten_a"): Actor => ({ type: "user", id: `usr_owner_${tenant}`, scopes: "*", platformAdmin: false, memberships: { [tenant]: "owner" } })

const sample = (over: any = {}) => ({
  manifest_version: 1, slug: "acme-delivery", version: "1.0.0",
  name: { en: "Acme Delivery", ar: "أكمي للتوصيل" }, summary: { en: "Same-day delivery in Bahrain." }, description: { en: "Creates delivery jobs for paid orders." },
  category: "shipping_delivery", developer: { name: "Acme Ltd", website: "https://acme.example.com", support_email: "help@acme.example.com", privacy_policy_url: "https://acme.example.com/privacy" },
  distribution: "private", delivery: "external", countries: ["BH"], provides: ["shipping.delivery", "shipping.tracking"],
  permissions: {
    role: "operator",
    scopes: [{ scope: "orders:read", reason: { en: "Read paid orders to create deliveries." } }, { scope: "orders:write", reason: { en: "Mark orders shipped." }, optional: true }],
    events: [{ event: "order.created", reason: { en: "Start a delivery when an order is placed." } }],
    data: { customer_personal_data: "masked", stores_data_outside_sedra: true, data_locations: ["BH"] },
  },
  configuration: { fields: [
    { key: "pickup_area", type: "select", label: { en: "Pickup area" }, required: true, options: [{ value: "manama", label: { en: "Manama" } }, { value: "muharraq", label: { en: "Muharraq" } }] },
    { key: "api_key", type: "secret", label: { en: "Acme API key" }, required: true },
    { key: "express", type: "boolean", label: { en: "Express" }, default: false },
  ] },
  endpoints: { base_url: "https://hooks.acme.example.com", webhook_path: "/sedra/events", health_path: "/health" },
  pricing: { model: "external_subscription", billed_by: "developer" },
  support: { email: "help@acme.example.com" },
  ...over,
})

/* ------------------------------------------------------------------------------------------- manifest */

describe("app manifest", () => {
  it("accepts a complete manifest and fills defaults", () => {
    const r = validateManifest(sample())
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.manifest.languages).toEqual(["en"])
  })
  it("never lets an app request sensitive payment operations or app management", () => {
    for (const scope of ["payments:sensitive", "apps:write"]) {
      const r = validateManifest(sample({ permissions: { ...sample().permissions, scopes: [{ scope, reason: { en: "x" } }], events: [] } }))
      expect(r.ok).toBe(false)
    }
    expect(GRANTABLE_SCOPES).not.toContain("payments:sensitive")
  })
  it("requires the scope that covers each subscribed event", () => {
    const m = sample({ permissions: { ...sample().permissions, scopes: [{ scope: "catalog:read", reason: { en: "x" } }] } })
    const r = validateManifest(m)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.issues.map((i) => i.message).join()).toMatch(/order.created needs the orders:read scope/)
  })
  it("rejects unknown fields, http URLs, unsafe patterns and secret defaults (no code, declarative only)", () => {
    expect(validateManifest({ ...sample(), script: "alert(1)" }).ok).toBe(false)
    expect(validateManifest(sample({ endpoints: { base_url: "http://acme.example.com" } })).ok).toBe(false)
    const f = (field: any) => validateManifest(sample({ configuration: { fields: [field] } }))
    expect(f({ key: "a", type: "text", label: { en: "A" }, pattern: "(a+)+$" }).ok).toBe(false)
    expect(f({ key: "a", type: "secret", label: { en: "A" }, default: "x" }).ok).toBe(false)
    expect(f({ key: "a", type: "select", label: { en: "A" } }).ok).toBe(false)
    expect(f({ key: "a", type: "text", label: { en: "A" }, visible_if: { field: "zzz", equals: true } }).ok).toBe(false)
  })
  it("public apps may not request the manager role or Sedra billing", () => {
    expect(validateManifest(sample({ distribution: "public", permissions: { ...sample().permissions, role: "manager" } })).ok).toBe(false)
    expect(validateManifest(sample({ pricing: { model: "one_time", billed_by: "sedra" } })).ok).toBe(false)
  })
  it("the committed JSON Schema is generated from the Zod schema", () => {
    const file = path.join(__dirname, "../../../../../../docs/schemas/app-manifest.schema.json")
    const generated = JSON.stringify(manifestJsonSchema(), null, 2) + "\n"
    if (process.env.UPDATE_SCHEMAS === "1") fs.writeFileSync(file, generated)
    expect(fs.readFileSync(file, "utf8")).toEqual(generated)
  })
})

describe("declarative configuration", () => {
  const fields = AppManifest.parse(sample()).configuration.fields
  it("validates types, options and requirement, and refuses secrets", () => {
    expect(validateConfig(fields, { pickup_area: "manama" }).ok).toBe(true)
    expect(validateConfig(fields, { pickup_area: "riffa" }).ok).toBe(false)
    expect(validateConfig(fields, {}).ok).toBe(false)
    expect(validateConfig(fields, {}, { partial: true }).ok).toBe(true)
    expect(validateConfig(fields, { pickup_area: "manama", api_key: "k" }).ok).toBe(false)
    expect(validateConfig(fields, { pickup_area: "manama", nope: 1 }).ok).toBe(false)
    expect(validateConfig(fields, { pickup_area: "manama", express: "yes" }).ok).toBe(false)
  })
})

/* ------------------------------------------------------------------------------------- first-party catalog */

describe("first-party catalog", () => {
  it("every entry is a valid native manifest with a unique slug and an honest binding", () => {
    const slugs = new Set<string>()
    for (const a of FIRST_PARTY_APPS) {
      expect(manifestIssues(a.manifest)).toEqual([])
      expect(a.manifest.delivery).toBe("native")
      expect(slugs.has(a.manifest.slug)).toBe(false)
      slugs.add(a.manifest.slug)
      if (a.availability === "planned") expect(a.native.binding.kind).toBe("none")
      else expect(a.native.binding.kind).not.toBe("none")
    }
  })
  it("maps the Bahrain PoC integrations", () => {
    const s = FIRST_PARTY_APPS.map((a) => a.manifest.slug)
    for (const x of ["tap-payments", "credimax", "benefit-gateway", "offline-payments", "ai-assistants", "media-library", "bookings", "vending-machines", "address-intelligence", "custom-domains"]) expect(s).toContain(x)
  })
})

/* ------------------------------------------------------------------------------------------- webhooks */

describe("webhooks (Standard Webhooks)", () => {
  const secret = "whsec_" + Buffer.from("0123456789abcdef0123456789abcdef").toString("base64")
  it("signs so receivers can verify, and rejects tampering and replays", () => {
    const body = JSON.stringify({ type: "app.ping" })
    const ts = 1_800_000_000
    const h = { "webhook-id": "evt_1", "webhook-timestamp": String(ts), "webhook-signature": signPayload(secret, "evt_1", ts, body) }
    expect(verifySignature(secret, h, body, ts + 10)).toBe(true)
    expect(verifySignature(secret, h, body + " ", ts + 10)).toBe(false)
    expect(verifySignature(secret, h, body, ts + 3600)).toBe(false)
    expect(verifySignature("whsec_" + Buffer.from("x".repeat(32)).toString("base64"), h, body, ts)).toBe(false)
  })
  it("backs off and stops after the last attempt", () => {
    const t0 = 1_000_000
    expect(nextAttemptAt(0, t0)!.getTime()).toBe(t0)
    expect(nextAttemptAt(1, t0)!.getTime()).toBeGreaterThanOrEqual(t0 + 60_000)
    expect(nextAttemptAt(MAX_ATTEMPTS, t0)).toBeNull()
  })
  it("only delivers to public https hosts (SSRF guard)", async () => {
    const pub = async () => [{ address: "93.184.216.34" }]
    await expect(assertDeliverableUrl("https://hooks.example.com/x", pub)).resolves.toBeTruthy()
    for (const u of ["http://hooks.example.com/x", "https://127.0.0.1/x", "https://localhost/x", "https://hooks.example.com:8443/x", "https://user:pw@hooks.example.com/x"]) {
      await expect(assertDeliverableUrl(u, pub)).rejects.toThrow()
    }
    await expect(assertDeliverableUrl("https://internal.example.com/x", async () => [{ address: "10.0.0.5" }])).rejects.toThrow()
    await expect(assertDeliverableUrl("https://meta.example.com/x", async () => [{ address: "169.254.169.254" }])).rejects.toThrow()
  })
})

/* -------------------------------------------------------------------------------------- capabilities */

describe("App Store capabilities", () => {
  const caps = listCapabilities().filter((c) => c.name.startsWith("apps."))
  it("are registered with MCP-safe names, titles and scopes", () => {
    expect(caps.length).toBeGreaterThanOrEqual(17)
    for (const c of caps) {
      expect(c.name.replace(/\./g, "_").length).toBeLessThanOrEqual(64)
      expect(c.title.length).toBeGreaterThan(3)
      expect(c.scope).toBe(c.action === "read" ? "apps:read" : "apps:write")
      expect(describeCapability(c).input_schema.additionalProperties).toBe(false)
    }
  })
  it("every change to what an app may do is a human approval for AI", () => {
    for (const n of ["apps.install", "apps.installations.configure", "apps.installations.activate", "apps.installations.deactivate", "apps.installations.permissions.update", "apps.installations.upgrade", "apps.uninstall", "apps.private.register"]) {
      expect(caps.find((c) => c.name === n)?.humanApproval).toBe(true)
    }
    expect(describeCapability(caps.find((c) => c.name === "apps.uninstall")!).destructive).toBe(true)
  })
  it("no capability accepts secret values", () => {
    for (const c of caps) expect(JSON.stringify(describeCapability(c).input_schema)).not.toMatch(/secret|password|api_key/i)
  })
  it("a manager cannot install apps (owner only), even after approval", async () => {
    const { c } = world()
    const cap = caps.find((x) => x.name === "apps.install")!
    const manager: Actor = { type: "user", id: "usr_m", scopes: "*", platformAdmin: false, memberships: { ten_a: "manager" } }
    await expect(cap.handler({ container: c, actor: manager, tenantId: "ten_a", vendorId: null, channel: "test", requestId: "r" }, { app: "acme-delivery" })).rejects.toThrow(/owner/)
  })
})

/* ------------------------------------------------------------------------------------- lifecycle */

describe("installation lifecycle", () => {
  const ok = async () => [{ address: "93.184.216.34" }]
  async function installed() {
    const w = world()
    await A.registerPrivateApp(w.c, owner(), "ten_a", sample())
    const r = await A.install(w.c, owner(), "ten_a", { app: "acme-delivery", config: { pickup_area: "manama" } })
    return { ...w, id: r.installation.id as string, r }
  }

  it("install grants required permissions only, and waits for secrets", async () => {
    const { r, reg } = await installed()
    expect(r.installation.status).toBe("pending_configuration")
    expect(r.readiness.missing_secrets).toEqual(["api_key"])
    expect(reg.tables.AppGrant.filter((g: any) => g.kind === "scope").map((g: any) => g.key)).toEqual(["orders:read"])
    expect(reg.tables.AppGrant.filter((g: any) => g.kind === "event").map((g: any) => g.key)).toEqual(["order.created"])
  })

  it("refuses scopes the app did not request and native integrations", async () => {
    const w = world()
    await A.registerPrivateApp(w.c, owner(), "ten_a", sample())
    await expect(A.install(w.c, owner(), "ten_a", { app: "acme-delivery", scopes: ["catalog:write"] })).rejects.toThrow(/does not request/)
    await expect(A.install(w.c, owner(), "ten_a", { app: "tap-payments" })).rejects.toMatchObject({ details: { reason: "native_integration" } })
  })

  it("keeps private apps and installations inside their business", async () => {
    const { c, id } = await installed()
    await expect(A.resolveApp(c, "ten_b", "acme-delivery")).rejects.toThrow(/not found/)
    await expect(A.install(c, owner("ten_b"), "ten_b", { app: "acme-delivery" })).rejects.toThrow(/not found/)
    await expect(A.installationDetails(c, "ten_b", id)).rejects.toThrow(/not found/)
    await expect(A.uninstall(c, owner("ten_b"), "ten_b", id)).rejects.toThrow(/not found/)
    const cat = await A.catalog(c, "ten_b")
    expect(cat.apps.map((a: any) => a.slug)).not.toContain("acme-delivery")
  })

  it("seals secrets, activates with a scoped credential and delivers signed events", async () => {
    const { c, reg, ten, id } = await installed()
    const s = await A.setCredentials(c, owner(), "ten_a", id, { api_key: "acme_live_secret_value" })
    expect(JSON.stringify(s)).not.toContain("acme_live_secret_value")
    expect(reg.tables.AppCredential[0].secret_box).not.toContain("acme_live_secret_value")
    expect(s.installation.status).toBe("inactive")

    const a = await A.activate(c, owner(), "ten_a", id)
    expect(a.installation.status).toBe("active")
    const client = ten.tables.ApiClient[0]
    expect(client.scopes.scopes).toEqual(["orders:read"])
    expect(ten.tables.TenantMember.filter((m: any) => m.actor_id === client.id).map((m: any) => [m.tenant_id, m.role])).toEqual([["ten_a", "operator"]])
    expect(reg.tables.AppWebhook[0].url).toBe("https://hooks.acme.example.com/sedra/events")
    expect(reg.tables.AppDelivery.map((d: any) => d.event)).toEqual(["app.installed"])

    const seen: any[] = []
    const fetcher = async (url: string, init: any) => { seen.push({ url, init }); return { status: 200 } }
    const out = await A.dispatchDue(c, { fetcher, lookup: ok })
    expect(out.sent).toBe(1)
    const cred = await A.issueAppCredential(c, owner(), "ten_a", id)
    expect(verifySignature(cred.webhook_signing_secret as string, seen[0].init.headers, seen[0].init.body, Math.floor(Date.now() / 1000))).toBe(true)
    expect(String(cred.api_key)).toMatch(/^sdr_int_/)
    expect(JSON.parse(seen[0].init.body)).toMatchObject({ type: "app.installed", business: { id: "ten_a" }, installation_id: id })
  })

  it("permission changes apply to the credential immediately; required ones cannot be revoked", async () => {
    const { c, ten, id } = await installed()
    await A.setCredentials(c, owner(), "ten_a", id, { api_key: "k" })
    await A.activate(c, owner(), "ten_a", id)
    await A.updatePermissions(c, owner(), "ten_a", id, { grant: { scopes: ["orders:write"] } })
    expect(ten.tables.ApiClient[0].scopes.scopes.sort()).toEqual(["orders:read", "orders:write"])
    await A.updatePermissions(c, owner(), "ten_a", id, { revoke: { scopes: ["orders:write"] } })
    expect(ten.tables.ApiClient[0].scopes.scopes).toEqual(["orders:read"])
    await expect(A.updatePermissions(c, owner(), "ten_a", id, { revoke: { scopes: ["orders:read"] } })).rejects.toMatchObject({ details: { reason: "required_permission" } })
  })

  it("retries failed deliveries with back-off, then marks them dead; health degrades", async () => {
    const { c, reg, id } = await installed()
    await A.setCredentials(c, owner(), "ten_a", id, { api_key: "k" })
    await A.activate(c, owner(), "ten_a", id)
    const fail = async () => ({ status: 500 })
    let at = Date.now()
    for (let n = 0; n < MAX_ATTEMPTS; n++) {
      await A.dispatchDue(c, { fetcher: fail, lookup: ok, at: new Date(at) })
      at += 48 * 3600_000
    }
    const d = reg.tables.AppDelivery[0]
    expect(d.attempts).toBe(MAX_ATTEMPTS)
    expect(d.status).toBe("dead")
    expect(reg.tables.AppInstallation[0].health_status).toBe("degraded")
    const h = await A.checkHealth(c, "ten_a", id, { fetcher: async () => ({ status: 503 }), lookup: ok })
    expect(h.hints.join(" ")).toMatch(/5xx/)
    await A.retryDelivery(c, owner(), "ten_a", d.id)
    await A.dispatchDue(c, { fetcher: async () => ({ status: 204 }), lookup: ok })
    expect(reg.tables.AppDelivery[0].status).toBe("succeeded")
  })

  it("deactivate detaches the credential; uninstall revokes it and deletes secrets", async () => {
    const { c, reg, ten, id } = await installed()
    await A.setCredentials(c, owner(), "ten_a", id, { api_key: "k" })
    await A.activate(c, owner(), "ten_a", id)
    const clientId = ten.tables.ApiClient[0].id
    await A.deactivate(c, owner(), "ten_a", id)
    expect(ten.tables.TenantMember.filter((m: any) => m.actor_id === clientId)).toEqual([])
    expect(ten.tables.ApiClient[0].status).toBe("active")
    await A.activate(c, owner(), "ten_a", id)
    expect(ten.tables.TenantMember.filter((m: any) => m.actor_id === clientId).length).toBe(1)
    await A.uninstall(c, owner(), "ten_a", id)
    expect(ten.tables.ApiClient[0].status).toBe("revoked")
    expect(reg.tables.AppCredential.every((x: any) => x.deleted_at)).toBe(true)
    expect(reg.tables.AppInstallation[0].status).toBe("uninstalled")
    expect(reg.tables.AppDelivery.some((d: any) => d.event === "app.uninstalled" && d.status === "pending")).toBe(true)
    // A new install is possible after removal.
    await expect(A.install(c, owner(), "ten_a", { app: "acme-delivery" })).resolves.toBeTruthy()
  })

  it("upgrades only with explicit acceptance of new permissions", async () => {
    const { c, id } = await installed()
    const v2 = sample({ version: "1.1.0" })
    v2.permissions.scopes.push({ scope: "catalog:read", reason: { en: "Read product weights." } } as any)
    await A.registerPrivateApp(c, owner(), "ten_a", v2)
    await expect(A.upgrade(c, owner(), "ten_a", id, {})).rejects.toMatchObject({ details: { reason: "new_permissions", new_required_scopes: ["catalog:read"] } })
    const u = await A.upgrade(c, owner(), "ten_a", id, { accept_new_permissions: true })
    expect(u.installation.version).toBe("1.1.0")
  })

  it("compares and recommends deterministically", async () => {
    const { c } = await installed()
    const cmp = await A.compareApps(c, "ten_a", ["acme-delivery", "address-intelligence"])
    expect(cmp.apps.map((a: any) => a.first_party)).toEqual([false, true])
    const rec = await A.recommendApps(c, "ten_a", "I need delivery for my orders")
    expect(rec.recommendations.map((r: any) => r.slug)).toContain("acme-delivery")
  })

  it("the event catalog only lists events tied to a grantable scope", () => {
    for (const [, e] of Object.entries(APP_EVENTS)) if (e.scope) expect(GRANTABLE_SCOPES).toContain(e.scope as any)
  })
})
