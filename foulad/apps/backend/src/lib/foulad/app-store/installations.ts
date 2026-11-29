import crypto from "crypto"
import { FouladError } from "../errors"
import type { Actor, Role, Scope } from "../authz"
import { fingerprintOf, seal } from "../secret-box"
import { generateSecret } from "../keys"
import { APP_REGISTRY_MODULE } from "../../../modules/app-registry"
import { TENANT_MODULE } from "../../../modules/tenant"
import { CATEGORY_LABELS, explainPermissions, manifestHash, validateConfig, validateManifest, type AppManifestT } from "./manifest"
import { FIRST_PARTY_APPS, firstPartyBySlug, type FirstPartyApp, type NativeBinding } from "./catalog"
import { APP_EVENTS, LIFECYCLE_EVENTS } from "./events"
import { DISABLE_AFTER_FAILURES, MAX_ATTEMPTS, attemptDelivery, eventBody, newWebhookSecret, nextAttemptAt, openWebhookSecret, sealWebhookSecret, assertDeliverableUrl, type Fetcher } from "./webhooks"

/**
 * Per-business app lifecycle: install, configure, credentials, activate, permissions, upgrade, deactivate,
 * uninstall, health and webhook delivery. Every function takes the business id from the governed pipeline (never
 * from input) and filters every query by it, so one business's installation can never be read or changed through
 * another business.
 */
type C = any
const reg = (c: C) => c.resolve(APP_REGISTRY_MODULE)
const now = () => new Date()

/* ------------------------------------------------------------------------------------------- app resolution */

export type AppSource = {
  slug: string
  app_id: string | null
  version_id: string | null
  version: string
  manifest: AppManifestT
  first_party: FirstPartyApp | null
  status: string
}

/** Finds an app a business may see: first-party, published public/unlisted, or the business's own private app. */
export async function resolveApp(c: C, tenantId: string, slug: string, version?: string | null): Promise<AppSource> {
  const fp = firstPartyBySlug(slug)
  if (fp) return { slug, app_id: null, version_id: null, version: fp.manifest.version, manifest: fp.manifest, first_party: fp, status: fp.availability }
  const [app] = await reg(c).listApps({ slug }, { take: 1 })
  const own = app && app.distribution === "private" && app.owner_tenant_id === tenantId
  const visible = app && (own ? app.status !== "retired" && app.status !== "suspended" : app.distribution !== "private" && app.status === "published")
  if (!visible) throw new FouladError("not_found", "App not found")
  const filter: any = version ? { app_id: app.id, version } : { id: app.latest_version_id }
  const [v] = app.latest_version_id || version ? await reg(c).listAppVersions(filter, { take: 1 }) : []
  const okStatus = own ? !["rejected", "withdrawn"].includes(v?.status) : v?.status === "published"
  if (!v || !okStatus) throw new FouladError("not_found", "App version not found")
  return { slug, app_id: app.id, version_id: v.id, version: v.version, manifest: v.manifest, first_party: null, status: app.status }
}

/* ---------------------------------------------------------------------------------- native (first-party) state */

export type NativeState = "active" | "set_up" | "not_set_up" | "included" | "unavailable" | "unknown"

/** Reads the state of a first-party integration from the system that owns it (nothing is copied). */
export async function nativeState(c: C, tenantId: string, b: NativeBinding): Promise<NativeState> {
  try {
    switch (b.kind) {
      case "included": case "offline_payments": return "included"
      case "none": return "unavailable"
      case "module": {
        const { activeModules } = require("../business-modules")
        return (await activeModules(c, tenantId)).has(b.module) ? "active" : "not_set_up"
      }
      case "payment_account": {
        const { MERCHANT_PAYMENTS_MODULE } = require("../../../modules/merchant-payments")
        const rows = await c.resolve(MERCHANT_PAYMENTS_MODULE).listMerchantPaymentAccounts({ tenant_id: tenantId, provider: b.provider }, { take: 5 })
        const live = rows.filter((r: any) => r.status !== "removed")
        return live.some((r: any) => r.status === "enabled") ? "active" : live.some((r: any) => ["configured", "verified"].includes(r.status)) ? "set_up" : "not_set_up"
      }
      case "ai_connections": {
        const t = c.resolve(TENANT_MODULE)
        const seats = await t.listTenantMembers({ tenant_id: tenantId, actor_type: "api_client" }, { take: 500 })
        if (!seats.length) return "not_set_up"
        const clients = await t.listApiClients({ id: seats.map((s: any) => s.actor_id), kind: "ai_assistant", status: "active" }, { take: 500 })
        return clients.length ? "active" : "not_set_up"
      }
      case "domains": {
        const { WEBSITE_MODULE } = require("../../../modules/website")
        const rows = await c.resolve(WEBSITE_MODULE).listDomains({ tenant_id: tenantId, kind: "custom" }, { take: 20 })
        return rows.some((d: any) => d.status === "active") ? "active" : rows.some((d: any) => d.status !== "removed") ? "set_up" : "not_set_up"
      }
      case "marketplace_participation": {
        const { MARKETPLACE_MODULE } = require("../../../modules/marketplace")
        const rows = await c.resolve(MARKETPLACE_MODULE).listMarketplaceParticipations({ merchant_tenant_id: tenantId }, { take: 20 })
        return rows.some((p: any) => p.status === "approved") ? "active" : rows.some((p: any) => p.status === "pending") ? "set_up" : "not_set_up"
      }
    }
  } catch {
    return "unknown"
  }
}

/* ------------------------------------------------------------------------------------------------ views */

export function listingView(src: Pick<AppSource, "manifest" | "first_party" | "status">) {
  const m = src.manifest
  return {
    slug: m.slug, name: m.name, summary: m.summary, category: m.category, category_label: CATEGORY_LABELS[m.category], tags: m.tags,
    developer: { name: m.developer.name, website: m.developer.website, first_party: !!src.first_party },
    delivery: m.delivery, distribution: m.distribution, countries: m.countries, languages: m.languages, provides: m.provides,
    availability: src.first_party ? src.first_party.availability : src.status === "published" ? "available" : "private_draft",
    pricing: { model: m.pricing.model, billed_by: m.pricing.billed_by, trial_available: m.pricing.trial_available, notes: m.pricing.notes ?? null },
    icon_url: m.listing.icon_url ?? null, version: m.version,
  }
}

export function installationView(i: any, extra: Record<string, unknown> = {}) {
  return {
    id: i.id, app: i.app_slug, version: i.version, status: i.status, config: i.config ?? {},
    health: { status: i.health_status, checked_at: i.health_checked_at, detail: i.health_detail ?? null },
    has_api_credential: !!i.api_client_id, installed_by: i.installed_by, activated_at: i.activated_at, deactivated_at: i.deactivated_at,
    last_error: i.last_error ?? null, created_at: i.created_at, updated_at: i.updated_at, ...extra,
  }
}

const countryOfTenant = (t: any) => {
  const s = typeof t?.settings === "string" ? JSON.parse(t.settings) : t?.settings
  return String(s?.country_code ?? s?.country ?? "BH").toUpperCase()
}

/* ---------------------------------------------------------------------------------------- catalog */

export async function catalog(c: C, tenantId: string, f: { q?: string; category?: string; country?: string; provides?: string; include_planned?: boolean } = {}) {
  const [tenant] = await c.resolve(TENANT_MODULE).listTenants({ id: tenantId }, { take: 1 })
  const country = (f.country ?? countryOfTenant(tenant)).toUpperCase()
  const apps = await reg(c).listApps({}, { take: 1000 })
  const visible = apps.filter((a: any) => (a.distribution === "public" && a.status === "published") || (a.distribution === "private" && a.owner_tenant_id === tenantId && !["retired", "suspended"].includes(a.status)))
  const versions = visible.length ? await reg(c).listAppVersions({ id: visible.map((a: any) => a.latest_version_id).filter(Boolean) }, { take: 1000 }) : []
  const vById = new Map(versions.map((v: any) => [v.id, v]))
  const sources: AppSource[] = [
    ...FIRST_PARTY_APPS.map((fp) => ({ slug: fp.manifest.slug, app_id: null, version_id: null, version: fp.manifest.version, manifest: fp.manifest, first_party: fp, status: fp.availability })),
    ...visible.filter((a: any) => vById.has(a.latest_version_id)).map((a: any) => { const v: any = vById.get(a.latest_version_id); return { slug: a.slug, app_id: a.id, version_id: v.id, version: v.version, manifest: v.manifest, first_party: null, status: a.status } }),
  ]
  const q = f.q?.toLowerCase().trim()
  const hits = sources.filter((s) => {
    const m = s.manifest
    if (!f.include_planned && s.first_party?.availability === "planned" && !q) return false
    if (f.category && m.category !== f.category) return false
    if (f.provides && !m.provides.some((p) => p === f.provides || p.startsWith(`${f.provides}.`))) return false
    if (!m.countries.includes("*") && !m.countries.includes(country)) return false
    if (q && !JSON.stringify([m.slug, m.name, m.summary, m.tags, m.provides, m.category]).toLowerCase().includes(q)) return false
    return true
  })
  const installs = await reg(c).listAppInstallations({ tenant_id: tenantId }, { take: 500 })
  const out: any[] = []
  for (const s of hits) {
    const inst = installs.find((i: any) => i.app_slug === s.slug && i.status !== "uninstalled")
    const state = s.first_party ? await nativeState(c, tenantId, s.first_party.native.binding) : inst ? inst.status : "not_installed"
    out.push({ ...listingView(s), installed: s.first_party ? { state, screen: s.first_party.native.screen } : inst ? { state, installation_id: inst.id } : { state } })
  }
  return { country, count: out.length, apps: out, categories: Object.entries(CATEGORY_LABELS).map(([id, label]) => ({ id, label, count: out.filter((a) => a.category === id).length })) }
}

export async function appDetails(c: C, tenantId: string, slug: string) {
  const s = await resolveApp(c, tenantId, slug)
  const m = s.manifest
  const [inst] = await reg(c).listAppInstallations({ tenant_id: tenantId, app_slug: slug, status: ["pending_configuration", "inactive", "active", "deactivated", "suspended"] }, { take: 1 })
  return {
    ...listingView(s),
    description: m.description, developer: m.developer, support: m.support, dependencies: m.dependencies, compatibility: m.compatibility,
    permissions: explainPermissions(m),
    configuration: { fields: m.configuration.fields, renderer_version: m.compatibility.config_renderer },
    sandbox: m.sandbox, screenshots: m.listing.screenshots, assistant_summary: m.ai?.assistant_summary ?? null,
    native: s.first_party ? { ...s.first_party.native, state: await nativeState(c, tenantId, s.first_party.native.binding) } : null,
    installation: inst ? installationView(inst) : null,
  }
}

/** Side-by-side comparison of 2 to 5 apps on the dimensions merchants ask about. */
export async function compareApps(c: C, tenantId: string, slugs: string[]) {
  const rows: any[] = []
  for (const slug of slugs) {
    const s = await resolveApp(c, tenantId, slug)
    const m = s.manifest
    rows.push({
      slug, name: m.name, category: m.category, first_party: !!s.first_party, availability: listingView(s).availability, countries: m.countries, provides: m.provides,
      pricing: m.pricing, role: m.permissions.role, scopes: m.permissions.scopes.map((x) => x.scope), write_access: m.permissions.scopes.some((x) => x.scope.endsWith(":write")),
      customer_personal_data: m.permissions.data.customer_personal_data, stores_data_outside_sedra: m.permissions.data.stores_data_outside_sedra,
      external_account_needed: m.dependencies.external_account ?? null, sandbox: m.sandbox.supported, languages: m.languages, support_languages: m.support.languages,
    })
  }
  const all = new Set(rows.flatMap((r) => r.provides))
  return { apps: rows, provides_matrix: [...all].sort().map((p) => ({ provides: p, by: Object.fromEntries(rows.map((r) => [r.slug, r.provides.includes(p)])) })) }
}

/**
 * Deterministic recommendations (no model call): scores catalog entries against the words of the need. AI
 * assistants explain and refine the result; the person decides.
 */
export async function recommendApps(c: C, tenantId: string, need: string, f: { category?: string; limit?: number } = {}) {
  const words = need.toLowerCase().split(/[^a-z0-9؀-ۿ]+/).filter((w) => w.length > 2)
  const { apps, country } = await catalog(c, tenantId, { category: f.category, include_planned: true })
  const scored = apps.map((a: any) => {
    const hay = JSON.stringify([a.name, a.summary, a.tags, a.provides, a.category_label]).toLowerCase()
    const matched = words.filter((w) => hay.includes(w))
    const score = matched.length * 10 + (a.availability === "available" ? 3 : a.availability === "preview" ? 1 : 0) + (a.developer.first_party ? 1 : 0)
    return { app: a, score, matched }
  }).filter((x: any) => x.matched.length).sort((a: any, b: any) => b.score - a.score).slice(0, f.limit ?? 5)
  return {
    country, need,
    recommendations: scored.map((x: any) => ({
      slug: x.app.slug, name: x.app.name, availability: x.app.availability, installed: x.app.installed, matched_terms: x.matched,
      why: `Matches ${x.matched.join(", ")}; ${x.app.availability === "planned" ? "planned, not installable yet" : x.app.availability === "preview" ? "built, awaiting verification" : "available"}; pricing model ${x.app.pricing.model}.`,
    })),
    note: "Recommendations are keyword matches against the catalog. Installing, permissions, credentials and any cost commitment are the owner's decision in the Sedra app.",
  }
}

/* ------------------------------------------------------------------------------------- installation */

async function getInstallation(c: C, tenantId: string, id: string) {
  const [i] = await reg(c).listAppInstallations({ id, tenant_id: tenantId }, { take: 1 })
  if (!i || i.status === "uninstalled") throw new FouladError("not_found", "Installation not found")
  return i
}

async function manifestOf(c: C, i: any): Promise<AppManifestT> {
  const [v] = await reg(c).listAppVersions({ id: i.version_id }, { take: 1 })
  if (!v) throw new FouladError("internal", "Installed version is missing")
  return v.manifest
}

async function logEvent(c: C, i: { id: string; tenant_id: string }, kind: string, actor: Actor | null, detail: Record<string, unknown> = {}) {
  await reg(c).createAppInstallationEvents({ tenant_id: i.tenant_id, installation_id: i.id, kind, actor: actor ? `${actor.type}:${actor.id}` : "system", detail })
}

async function grantsOf(c: C, i: { id: string; tenant_id: string }) {
  const rows = await reg(c).listAppGrants({ installation_id: i.id, tenant_id: i.tenant_id, status: "granted" }, { take: 200 })
  return { scopes: rows.filter((g: any) => g.kind === "scope").map((g: any) => g.key) as Scope[], events: rows.filter((g: any) => g.kind === "event").map((g: any) => g.key) as string[], rows }
}

/** Which required scopes/events plus the optional ones chosen. Rejects anything the manifest does not request. */
export function resolveGrants(m: AppManifestT, chosen: { scopes?: string[]; events?: string[] } = {}) {
  const requested = new Set(m.permissions.scopes.map((s) => s.scope))
  const requestedEvents = new Set(m.permissions.events.map((e) => e.event))
  for (const s of chosen.scopes ?? []) if (!requested.has(s as Scope)) throw new FouladError("invalid_input", `The app does not request ${s}`, { reason: "scope_not_requested", scope: s })
  for (const e of chosen.events ?? []) if (!requestedEvents.has(e)) throw new FouladError("invalid_input", `The app does not request ${e}`, { reason: "event_not_requested", event: e })
  const scopes = m.permissions.scopes.filter((s) => !s.optional || chosen.scopes?.includes(s.scope)).map((s) => s.scope)
  const events = m.permissions.events.filter((e) => !e.optional || chosen.events?.includes(e.event)).map((e) => e.event)
  for (const e of events) { const need = APP_EVENTS[e]?.scope; if (need && !scopes.includes(need as Scope)) throw new FouladError("invalid_input", `${e} needs the ${need} permission`, { reason: "event_needs_scope", event: e, scope: need }) }
  return { scopes, events }
}

/** What is still missing before activation (required settings and secrets). */
export async function readiness(c: C, i: any, m: AppManifestT) {
  const missing_settings = m.configuration.fields.filter((f) => f.type !== "secret" && f.required && f.default === undefined && (i.config?.[f.key] === undefined || i.config?.[f.key] === "") && (!f.visible_if || i.config?.[f.visible_if.field] === f.visible_if.equals)).map((f) => f.key)
  const creds = await reg(c).listAppCredentials({ installation_id: i.id, tenant_id: i.tenant_id }, { take: 50 })
  const have = new Set(creds.map((x: any) => x.field))
  const missing_secrets = m.configuration.fields.filter((f) => f.type === "secret" && f.required && !have.has(f.key) && (!f.visible_if || i.config?.[f.visible_if.field] === f.visible_if.equals)).map((f) => f.key)
  return { ready: !missing_settings.length && !missing_secrets.length, missing_settings, missing_secrets }
}

export async function installPreview(c: C, tenantId: string, input: { app: string; version?: string; scopes?: string[]; events?: string[] }) {
  const s = await resolveApp(c, tenantId, input.app, input.version)
  if (s.first_party) return { app: input.app, native: true, message: "This is part of Sedra. Set it up from its screen in the Sedra app; nothing is installed.", screen: s.first_party.native.screen }
  const g = resolveGrants(s.manifest, input)
  return { app: input.app, version: s.version, name: s.manifest.name, developer: s.manifest.developer.name, will_grant: { role: s.manifest.permissions.role, scopes: g.scopes, events: g.events }, data: s.manifest.permissions.data, pricing: s.manifest.pricing, explanation: explainPermissions(s.manifest) }
}

export async function install(c: C, actor: Actor, tenantId: string, input: { app: string; version?: string; scopes?: string[]; events?: string[]; config?: Record<string, unknown> }) {
  const s = await resolveApp(c, tenantId, input.app, input.version)
  if (s.first_party) throw new FouladError("conflict", "This integration is part of Sedra; set it up from its screen in the Sedra app", { reason: "native_integration", screen: s.first_party.native.screen, availability: s.first_party.availability })
  const m = s.manifest
  const [tenant] = await c.resolve(TENANT_MODULE).listTenants({ id: tenantId }, { take: 1 })
  const country = countryOfTenant(tenant)
  if (!m.countries.includes("*") && !m.countries.includes(country)) throw new FouladError("conflict", `This app is not offered in ${country}`, { reason: "country_not_supported", countries: m.countries })
  if (m.dependencies.modules.length) {
    const { activeModules } = require("../business-modules")
    const active: Set<string> = await activeModules(c, tenantId)
    const missing = m.dependencies.modules.filter((x) => !active.has(x))
    if (missing.length) throw new FouladError("conflict", "Turn on the business features this app needs first", { reason: "missing_modules", modules: missing })
  }
  const existing = await reg(c).listAppInstallations({ tenant_id: tenantId, app_id: s.app_id, status: ["pending_configuration", "inactive", "active", "deactivated", "suspended"] }, { take: 1 })
  if (existing.length) throw new FouladError("conflict", "This app is already installed", { reason: "already_installed", installation_id: existing[0].id })
  const g = resolveGrants(m, input)
  const cfg = validateConfig(m.configuration.fields, input.config ?? {}, { partial: true })
  if (!cfg.ok) throw new FouladError("invalid_input", "Some settings are not valid", { issues: cfg.issues })
  const i = await reg(c).createAppInstallations({
    tenant_id: tenantId, app_id: s.app_id, app_slug: s.slug, version_id: s.version_id, version: s.version, status: "pending_configuration",
    config: cfg.config, installed_by: actor.id,
  })
  await reg(c).createAppGrants([
    ...g.scopes.map((k) => ({ tenant_id: tenantId, installation_id: i.id, kind: "scope", key: k, sensitive: k.endsWith(":write"), status: "granted", granted_by: actor.id })),
    ...g.events.map((k) => ({ tenant_id: tenantId, installation_id: i.id, kind: "event", key: k, sensitive: false, status: "granted", granted_by: actor.id })),
  ])
  const r = await readiness(c, i, m)
  const status = r.ready ? "inactive" : "pending_configuration"
  const updated = await reg(c).updateAppInstallations({ id: i.id, status })
  await logEvent(c, i, "installed", actor, { version: s.version, scopes: g.scopes, events: g.events })
  return { installation: installationView(updated, { granted: g }), readiness: r, next: r.ready ? "activate" : "configure" }
}

export async function configure(c: C, actor: Actor, tenantId: string, id: string, values: Record<string, unknown>) {
  const i = await getInstallation(c, tenantId, id)
  if (i.status === "suspended") throw new FouladError("conflict", "This installation is suspended by Sedra", { reason: "suspended" })
  const m = await manifestOf(c, i)
  const merged = { ...(i.config ?? {}), ...values }
  const v = validateConfig(m.configuration.fields, merged, { partial: true })
  if (!v.ok) throw new FouladError("invalid_input", "Some settings are not valid", { issues: v.issues })
  let updated = await reg(c).updateAppInstallations({ id: i.id, config: v.config })
  const r = await readiness(c, updated, m)
  if (updated.status === "pending_configuration" && r.ready) updated = await reg(c).updateAppInstallations({ id: i.id, status: "inactive" })
  await logEvent(c, i, "configured", actor, { keys: Object.keys(values) })
  if (updated.status === "active") await emit(c, updated, "app.config_changed", { keys: Object.keys(values), config: v.config })
  return { installation: installationView(updated), readiness: r }
}

/** People only (Sedra app route): stores the business's secrets for an app, sealed. Values are never returned. */
export async function setCredentials(c: C, actor: Actor, tenantId: string, id: string, values: Record<string, string>) {
  if (actor.type !== "user") throw new FouladError("forbidden", "Secrets are entered by a person in the Sedra app")
  const i = await getInstallation(c, tenantId, id)
  const m = await manifestOf(c, i)
  const secretFields = new Map(m.configuration.fields.filter((f) => f.type === "secret").map((f) => [f.key, f]))
  const out: { field: string; fingerprint: string }[] = []
  for (const [k, v] of Object.entries(values)) {
    const f = secretFields.get(k)
    if (!f) throw new FouladError("invalid_input", `${k} is not a secret setting of this app`)
    if (typeof v !== "string" || !v.length || v.length > 4000) throw new FouladError("invalid_input", `${k} is empty or too long`)
    if (f.pattern && !new RegExp(f.pattern).test(v)) throw new FouladError("invalid_input", `${k} does not match the expected format`)
    const { box, key_id } = seal({ value: v }, `sedra-app-cred:${tenantId}:${i.id}:${k}`)
    const [prev] = await reg(c).listAppCredentials({ installation_id: i.id, tenant_id: tenantId, field: k }, { take: 1 })
    const row = { secret_box: box, secret_key_id: key_id, fingerprint: fingerprintOf(v), updated_by: actor.id }
    if (prev) await reg(c).updateAppCredentials({ id: prev.id, ...row })
    else await reg(c).createAppCredentials({ tenant_id: tenantId, installation_id: i.id, field: k, ...row })
    out.push({ field: k, fingerprint: row.fingerprint })
  }
  let updated = i
  const r = await readiness(c, i, m)
  if (i.status === "pending_configuration" && r.ready) updated = await reg(c).updateAppInstallations({ id: i.id, status: "inactive" })
  await logEvent(c, i, "credentials_set", actor, { fields: out.map((o) => o.field) })
  return { installation: installationView(updated), credentials: out, readiness: r }
}

async function ensureApiClient(c: C, actor: Actor, i: any, m: AppManifestT, scopes: Scope[]) {
  const t = c.resolve(TENANT_MODULE)
  const role: Role = m.permissions.role
  if (!scopes.length) return null
  if (i.api_client_id) {
    const [cl] = await t.listApiClients({ id: i.api_client_id }, { take: 1 })
    if (cl && cl.status === "active") {
      await t.updateApiClients({ id: cl.id, scopes: { ...(cl.scopes ?? {}), scopes } })
      const seats = await t.listTenantMembers({ actor_type: "api_client", actor_id: cl.id, tenant_id: i.tenant_id }, { take: 1 })
      if (!seats.length) await t.createTenantMembers([{ tenant_id: i.tenant_id, actor_type: "api_client", actor_id: cl.id, role }])
      return cl.id
    }
  }
  const { issueApiClient } = require("../api-clients")
  // The token issued here is discarded: nobody holds a usable key until the business (private apps) or the
  // developer's OAuth exchange (public apps, Phase 1b) receives one through a people-only route.
  const r = await issueApiClient(c, actor, { name: `App: ${m.name.en}`.slice(0, 100), kind: "integration", preset: "custom", scopes, tenants: [{ tenant: i.tenant_id, role }], expires_in_days: 365 })
  const [cl] = await t.listApiClients({ id: r.api_client.id }, { take: 1 })
  await t.updateApiClients({ id: cl.id, key_hash: crypto.createHash("sha256").update(crypto.randomBytes(32)).digest("hex"), scopes: { ...(cl.scopes ?? {}), scopes, app: { installation_id: i.id, slug: i.app_slug } } })
  return cl.id
}

async function detachApiClient(c: C, i: any, revoke: boolean) {
  if (!i.api_client_id) return
  const t = c.resolve(TENANT_MODULE)
  const seats = await t.listTenantMembers({ actor_type: "api_client", actor_id: i.api_client_id, tenant_id: i.tenant_id }, { take: 10 })
  if (seats.length) await t.deleteTenantMembers(seats.map((s: any) => s.id))
  if (revoke) await t.updateApiClients({ id: i.api_client_id, status: "revoked" })
}

async function ensureWebhook(c: C, i: any, m: AppManifestT, events: string[]) {
  if (!m.endpoints?.webhook_path) return null
  const url = new URL(m.endpoints.webhook_path, m.endpoints.base_url).toString()
  const all = [...new Set([...LIFECYCLE_EVENTS, ...events])]
  const [wh] = await reg(c).listAppWebhooks({ installation_id: i.id, tenant_id: i.tenant_id }, { take: 1 })
  if (wh) return reg(c).updateAppWebhooks({ id: wh.id, url, events: all, ...(wh.status === "paused" ? { status: "active" } : {}) })
  const { box, key_id } = sealWebhookSecret(newWebhookSecret(), i.tenant_id, i.id)
  return reg(c).createAppWebhooks({ tenant_id: i.tenant_id, installation_id: i.id, url, events: all, secret_box: box, secret_key_id: key_id, status: "active", consecutive_failures: 0 })
}

export async function activate(c: C, actor: Actor, tenantId: string, id: string) {
  const i = await getInstallation(c, tenantId, id)
  if (i.status === "active") return { installation: installationView(i), already_active: true }
  if (i.status === "suspended") throw new FouladError("conflict", "This installation is suspended by Sedra", { reason: "suspended" })
  const m = await manifestOf(c, i)
  const r = await readiness(c, i, m)
  if (!r.ready) throw new FouladError("conflict", "Finish the app's settings first", { reason: "not_configured", ...r })
  const g = await grantsOf(c, i)
  const api_client_id = await ensureApiClient(c, actor, i, m, g.scopes)
  await ensureWebhook(c, i, m, g.events)
  const updated = await reg(c).updateAppInstallations({ id: i.id, status: "active", api_client_id, activated_at: now(), deactivated_at: null, last_error: null })
  await logEvent(c, i, "activated", actor, { scopes: g.scopes, events: g.events })
  await emit(c, updated, "app.installed", { version: i.version, scopes: g.scopes, events: g.events, config: updated.config ?? {} })
  return { installation: installationView(updated, { granted: { scopes: g.scopes, events: g.events } }), credential_delivery: m.distribution === "private" ? "owner_route" : "oauth_pending" }
}

export async function deactivate(c: C, actor: Actor, tenantId: string, id: string, reason?: string) {
  const i = await getInstallation(c, tenantId, id)
  if (i.status === "deactivated") return { installation: installationView(i) }
  // The deactivation notice is sent before access is removed, so the app learns why its calls stop.
  if (i.status === "active") await emit(c, i, "app.deactivated", { reason: reason ?? null })
  await detachApiClient(c, i, false)
  const updated = await reg(c).updateAppInstallations({ id: i.id, status: "deactivated", deactivated_at: now() })
  const whs = await reg(c).listAppWebhooks({ installation_id: i.id, tenant_id: tenantId }, { take: 5 })
  if (whs.length) await reg(c).updateAppWebhooks(whs.filter((w: any) => w.status === "active").map((w: any) => ({ id: w.id, status: "paused" })))
  await logEvent(c, i, "deactivated", actor, { reason: reason ?? null })
  return { installation: installationView(updated) }
}

export async function updatePermissions(c: C, actor: Actor, tenantId: string, id: string, ch: { grant?: { scopes?: string[]; events?: string[] }; revoke?: { scopes?: string[]; events?: string[] } }) {
  const i = await getInstallation(c, tenantId, id)
  const m = await manifestOf(c, i)
  const g = await grantsOf(c, i)
  const reqScopes = new Map(m.permissions.scopes.map((s) => [s.scope as string, s]))
  const reqEvents = new Map(m.permissions.events.map((e) => [e.event, e]))
  const addS = (ch.grant?.scopes ?? []).filter((s) => !g.scopes.includes(s as Scope))
  const addE = (ch.grant?.events ?? []).filter((e) => !g.events.includes(e))
  for (const s of addS) if (!reqScopes.has(s)) throw new FouladError("invalid_input", `The app does not request ${s}`, { reason: "scope_not_requested" })
  for (const e of addE) if (!reqEvents.has(e)) throw new FouladError("invalid_input", `The app does not request ${e}`, { reason: "event_not_requested" })
  for (const s of ch.revoke?.scopes ?? []) if (reqScopes.get(s) && !reqScopes.get(s)!.optional) throw new FouladError("conflict", `${s} is required by the app; deactivate or uninstall it instead`, { reason: "required_permission" })
  for (const e of ch.revoke?.events ?? []) if (reqEvents.get(e) && !reqEvents.get(e)!.optional) throw new FouladError("conflict", `${e} is required by the app; deactivate or uninstall it instead`, { reason: "required_permission" })
  const nextScopes = [...g.scopes.filter((s) => !(ch.revoke?.scopes ?? []).includes(s)), ...addS] as Scope[]
  const nextEvents = [...g.events.filter((e) => !(ch.revoke?.events ?? []).includes(e)), ...addE]
  for (const e of nextEvents) { const need = APP_EVENTS[e]?.scope; if (need && !nextScopes.includes(need as Scope)) throw new FouladError("invalid_input", `${e} needs the ${need} permission`, { reason: "event_needs_scope" }) }
  const revoked = g.rows.filter((r: any) => (r.kind === "scope" && (ch.revoke?.scopes ?? []).includes(r.key)) || (r.kind === "event" && (ch.revoke?.events ?? []).includes(r.key)))
  if (revoked.length) await reg(c).updateAppGrants(revoked.map((r: any) => ({ id: r.id, status: "revoked", revoked_by: actor.id, revoked_at: now() })))
  const added = [...addS.map((k) => ({ kind: "scope", key: k, sensitive: k.endsWith(":write") })), ...addE.map((k) => ({ kind: "event", key: k, sensitive: false }))]
  if (added.length) await reg(c).createAppGrants(added.map((a) => ({ ...a, tenant_id: tenantId, installation_id: i.id, status: "granted", granted_by: actor.id })))
  if (i.status === "active") {
    // Revocation takes effect on the app's credential immediately.
    if (i.api_client_id) {
      const t = c.resolve(TENANT_MODULE)
      const [cl] = await t.listApiClients({ id: i.api_client_id }, { take: 1 })
      if (cl) await t.updateApiClients({ id: cl.id, scopes: { ...(cl.scopes ?? {}), scopes: nextScopes } })
    } else if (nextScopes.length) {
      await reg(c).updateAppInstallations({ id: i.id, api_client_id: await ensureApiClient(c, actor, i, m, nextScopes) })
    }
    await ensureWebhook(c, i, m, nextEvents)
    await emit(c, i, "app.permissions_changed", { scopes: nextScopes, events: nextEvents })
  }
  await logEvent(c, i, "permissions_changed", actor, { granted: added.map((a) => a.key), revoked: revoked.map((r: any) => r.key) })
  return { installation: installationView(i), granted: { scopes: nextScopes, events: nextEvents } }
}

export async function upgradePreview(c: C, tenantId: string, id: string, version?: string) {
  const i = await getInstallation(c, tenantId, id)
  const target = await resolveApp(c, tenantId, i.app_slug, version)
  const current = await manifestOf(c, i)
  const had = new Set(current.permissions.scopes.map((s) => s.scope as string))
  const hadE = new Set(current.permissions.events.map((e) => e.event))
  return {
    from: i.version, to: target.version, same: target.version_id === i.version_id,
    new_required_scopes: target.manifest.permissions.scopes.filter((s) => !s.optional && !had.has(s.scope)).map((s) => s.scope),
    new_required_events: target.manifest.permissions.events.filter((e) => !e.optional && !hadE.has(e.event)).map((e) => e.event),
    removed_scopes: current.permissions.scopes.filter((s) => !target.manifest.permissions.scopes.some((x) => x.scope === s.scope)).map((s) => s.scope),
    new_settings: target.manifest.configuration.fields.filter((f) => f.required && !current.configuration.fields.some((x) => x.key === f.key)).map((f) => f.key),
  }
}

/** Moves an installation to another version. New required permissions need `accept_new_permissions`. */
export async function upgrade(c: C, actor: Actor, tenantId: string, id: string, input: { version?: string; accept_new_permissions?: boolean }) {
  const p = await upgradePreview(c, tenantId, id, input.version)
  if (p.same) throw new FouladError("conflict", "Already on this version", { reason: "same_version" })
  if ((p.new_required_scopes.length || p.new_required_events.length) && !input.accept_new_permissions) {
    throw new FouladError("conflict", "The new version asks for more permissions; review and accept them", { reason: "new_permissions", ...p })
  }
  const i = await getInstallation(c, tenantId, id)
  const target = await resolveApp(c, tenantId, i.app_slug, input.version)
  const g = await grantsOf(c, i)
  // Keep what was granted and still requested; add new required grants; drop grants the new version no longer requests.
  const keepS = g.rows.filter((r: any) => r.kind === "scope" && !target.manifest.permissions.scopes.some((s) => s.scope === r.key))
  const keepE = g.rows.filter((r: any) => r.kind === "event" && !target.manifest.permissions.events.some((e) => e.event === r.key))
  if (keepS.length || keepE.length) await reg(c).updateAppGrants([...keepS, ...keepE].map((r: any) => ({ id: r.id, status: "revoked", revoked_by: actor.id, revoked_at: now() })))
  const add = [...p.new_required_scopes.map((k) => ({ kind: "scope", key: k, sensitive: k.endsWith(":write") })), ...p.new_required_events.map((k) => ({ kind: "event", key: k, sensitive: false }))]
  if (add.length) await reg(c).createAppGrants(add.map((a) => ({ ...a, tenant_id: tenantId, installation_id: i.id, status: "granted", granted_by: actor.id })))
  const v = validateConfig(target.manifest.configuration.fields, Object.fromEntries(Object.entries(i.config ?? {}).filter(([k]) => target.manifest.configuration.fields.some((f) => f.key === k && f.type !== "secret"))), { partial: true })
  let updated = await reg(c).updateAppInstallations({ id: i.id, version_id: target.version_id, version: target.version, config: v.ok ? v.config : {} })
  const r = await readiness(c, updated, target.manifest)
  if (updated.status === "active" && !r.ready) updated = await reg(c).updateAppInstallations({ id: i.id, status: "pending_configuration" })
  if (updated.status === "active") {
    const ng = await grantsOf(c, updated)
    await ensureApiClient(c, actor, updated, target.manifest, ng.scopes)
    await ensureWebhook(c, updated, target.manifest, ng.events)
    await emit(c, updated, "app.permissions_changed", { version: target.version, scopes: ng.scopes, events: ng.events })
  }
  await logEvent(c, i, "upgraded", actor, { from: p.from, to: p.to })
  return { installation: installationView(updated), readiness: r, changes: p }
}

/** Removes the app from the business: credential revoked, secrets deleted, webhooks disabled, grants revoked. */
export async function uninstall(c: C, actor: Actor, tenantId: string, id: string, reason?: string) {
  const i = await getInstallation(c, tenantId, id)
  if (i.status === "active") await emit(c, i, "app.uninstalled", { reason: reason ?? null })
  await detachApiClient(c, i, true)
  const r = reg(c)
  const creds = await r.listAppCredentials({ installation_id: i.id, tenant_id: tenantId }, { take: 100 })
  if (creds.length) await r.softDeleteAppCredentials(creds.map((x: any) => x.id))
  const g = await grantsOf(c, i)
  if (g.rows.length) await r.updateAppGrants(g.rows.map((x: any) => ({ id: x.id, status: "revoked", revoked_by: actor.id, revoked_at: now() })))
  const whs = await r.listAppWebhooks({ installation_id: i.id, tenant_id: tenantId }, { take: 10 })
  // Webhooks are disabled, not deleted, so the final app.uninstalled delivery can still be sent and retried.
  if (whs.length) await r.updateAppWebhooks(whs.map((w: any) => ({ id: w.id, status: "disabled", disabled_reason: "uninstalled" })))
  const pending = await r.listAppDeliveries({ installation_id: i.id, tenant_id: tenantId, status: "pending" }, { take: 1000 })
  const cancel = pending.filter((d: any) => d.event !== "app.uninstalled")
  if (cancel.length) await r.updateAppDeliveries(cancel.map((d: any) => ({ id: d.id, status: "cancelled", next_attempt_at: null })))
  const updated = await r.updateAppInstallations({ id: i.id, status: "uninstalled", uninstalled_at: now(), api_client_id: null })
  await logEvent(c, i, "uninstalled", actor, { reason: reason ?? null })
  return { installation: installationView(updated) }
}

/* ------------------------------------------------------------------------------------- events and delivery */

/**
 * Writes an event to the outbox of the installation's webhook if it subscribes to it. Idempotent per
 * (webhook, event_id). Returns the delivery rows created.
 */
export async function emit(c: C, i: any, event: string, data: Record<string, unknown>, eventId = `evt_${crypto.randomBytes(12).toString("hex")}`) {
  const r = reg(c)
  const whs = await r.listAppWebhooks({ installation_id: i.id, tenant_id: i.tenant_id }, { take: 5 })
  const targets = whs.filter((w: any) => (w.status === "active" || (event === "app.uninstalled" && w.status !== "disabled")) && (w.events ?? []).includes(event))
  if (!targets.length) return []
  const [tenant] = await c.resolve(TENANT_MODULE).listTenants({ id: i.tenant_id }, { take: 1 })
  const body = JSON.parse(eventBody(event, eventId, { id: i.tenant_id, handle: tenant?.handle }, i.id, data))
  const out: any[] = []
  for (const w of targets) {
    const [dup] = await r.listAppDeliveries({ webhook_id: w.id, event_id: eventId }, { take: 1 })
    if (dup) { out.push(dup); continue }
    out.push(await r.createAppDeliveries({ tenant_id: i.tenant_id, installation_id: i.id, webhook_id: w.id, event, event_id: eventId, payload: body, status: "pending", attempts: 0, next_attempt_at: now() }))
  }
  return out
}

export function computeHealth(h: { consecutive_failures: number; webhook_disabled: boolean; check_ok: boolean | null }) {
  if (h.webhook_disabled || h.consecutive_failures >= 10) return "failing" as const
  if (h.consecutive_failures >= 3 || h.check_ok === false) return "degraded" as const
  if (h.check_ok === null && h.consecutive_failures === 0) return "unknown" as const
  return "healthy" as const
}

async function refreshHealth(c: C, installationId: string, tenantId: string, patch: { check_ok?: boolean | null; detail?: Record<string, unknown> } = {}) {
  const r = reg(c)
  const [i] = await r.listAppInstallations({ id: installationId, tenant_id: tenantId }, { take: 1 })
  if (!i) return null
  const whs = await r.listAppWebhooks({ installation_id: i.id, tenant_id: tenantId }, { take: 5 })
  const failures = Math.max(0, ...whs.map((w: any) => w.consecutive_failures ?? 0))
  const disabled = whs.some((w: any) => w.status === "disabled" && w.disabled_reason !== "uninstalled")
  const prevCheck = i.health_detail?.check_ok ?? null
  const check_ok = patch.check_ok !== undefined ? patch.check_ok : prevCheck
  const status = computeHealth({ consecutive_failures: failures, webhook_disabled: disabled, check_ok })
  const detail = { ...(i.health_detail ?? {}), ...(patch.detail ?? {}), check_ok, webhook_consecutive_failures: failures, webhook_disabled: disabled }
  return r.updateAppInstallations({ id: i.id, health_status: status, health_checked_at: now(), health_detail: detail })
}

/** Sends due deliveries (scheduled job). `fetcher` and `lookup` are injectable for tests. */
export async function dispatchDue(c: C, o: { limit?: number; fetcher?: Fetcher; lookup?: (h: string) => Promise<{ address: string }[]>; at?: Date } = {}) {
  const r = reg(c)
  const at = o.at ?? now()
  const due = (await r.listAppDeliveries({ status: "pending", next_attempt_at: { $lte: at } }, { take: o.limit ?? 50, order: { next_attempt_at: "ASC" } }))
  const summary = { sent: 0, failed: 0, dead: 0, skipped: 0 }
  for (const d of due) {
    const [w] = await r.listAppWebhooks({ id: d.webhook_id, tenant_id: d.tenant_id }, { take: 1 })
    const [i] = await r.listAppInstallations({ id: d.installation_id, tenant_id: d.tenant_id }, { take: 1 })
    const allowed = w && i && (w.status === "active" ? i.status === "active" || d.event === "app.deactivated" : d.event === "app.uninstalled" || d.event === "app.deactivated")
    if (!allowed) { await r.updateAppDeliveries({ id: d.id, status: "cancelled", next_attempt_at: null, last_error: "webhook or installation no longer active" }); summary.skipped++; continue }
    let secret: string
    try { secret = openWebhookSecret(w.secret_box, w.secret_key_id, d.tenant_id, d.installation_id) } catch (e: any) {
      await r.updateAppDeliveries({ id: d.id, last_error: `signing secret unavailable: ${String(e?.message ?? e).slice(0, 120)}`, next_attempt_at: nextAttemptAt(Math.max(1, d.attempts ?? 0), at.getTime()) })
      summary.skipped++
      continue
    }
    const res = await attemptDelivery({ url: w.url, secret, eventId: d.event_id, body: JSON.stringify(d.payload), fetcher: o.fetcher, lookup: o.lookup, now: at.getTime() })
    const attempts = (d.attempts ?? 0) + 1
    if (res.ok) {
      await r.updateAppDeliveries({ id: d.id, status: "succeeded", attempts, last_status_code: res.status, last_error: null, delivered_at: at, next_attempt_at: null })
      if (w.consecutive_failures) await r.updateAppWebhooks({ id: w.id, consecutive_failures: 0 })
      summary.sent++
    } else {
      const next = nextAttemptAt(attempts, at.getTime())
      await r.updateAppDeliveries({ id: d.id, status: next ? "pending" : "dead", attempts, last_status_code: res.status, last_error: res.error, next_attempt_at: next })
      const failures = (w.consecutive_failures ?? 0) + 1
      const disable = failures >= DISABLE_AFTER_FAILURES && w.status === "active"
      await r.updateAppWebhooks({ id: w.id, consecutive_failures: failures, ...(disable ? { status: "disabled", disabled_reason: "too_many_failures" } : {}) })
      if (next) summary.failed++; else summary.dead++
    }
    await refreshHealth(c, d.installation_id, d.tenant_id, { detail: { last_delivery: { event: d.event, ok: res.ok, status: res.status, at: at.toISOString() } } })
  }
  return { due: due.length, ...summary, max_attempts: MAX_ATTEMPTS }
}

export async function sendTestEvent(c: C, actor: Actor, tenantId: string, id: string, o: { fetcher?: Fetcher; lookup?: (h: string) => Promise<{ address: string }[]> } = {}) {
  const i = await getInstallation(c, tenantId, id)
  if (i.status !== "active") throw new FouladError("conflict", "Activate the app before sending a test event", { reason: "not_active" })
  const created = await emit(c, i, "app.ping", { message: "Test event from Sedra", requested_by: actor.type })
  if (!created.length) throw new FouladError("conflict", "This app has no webhook endpoint", { reason: "no_webhook" })
  const res = await dispatchDue(c, { limit: 5, fetcher: o.fetcher, lookup: o.lookup })
  const [d] = await reg(c).listAppDeliveries({ id: created[0].id, tenant_id: tenantId }, { take: 1 })
  await logEvent(c, i, "test_event_sent", actor, { delivery_id: d.id, status: d.status })
  return { delivery: deliveryView(d), dispatch: res }
}

export const deliveryView = (d: any) => ({ id: d.id, event: d.event, event_id: d.event_id, status: d.status, attempts: d.attempts, last_status_code: d.last_status_code, last_error: d.last_error, next_attempt_at: d.next_attempt_at, delivered_at: d.delivered_at, created_at: d.created_at })

export async function listDeliveries(c: C, tenantId: string, f: { installation_id?: string; status?: string; limit?: number }) {
  const rows = await reg(c).listAppDeliveries({ tenant_id: tenantId, ...(f.installation_id ? { installation_id: f.installation_id } : {}), ...(f.status ? { status: f.status } : {}) }, { take: f.limit ?? 50, order: { created_at: "DESC" } })
  return { count: rows.length, deliveries: rows.map(deliveryView) }
}

export async function retryDelivery(c: C, actor: Actor, tenantId: string, id: string) {
  const [d] = await reg(c).listAppDeliveries({ id, tenant_id: tenantId }, { take: 1 })
  if (!d) throw new FouladError("not_found", "Delivery not found")
  if (!["dead", "failed", "pending"].includes(d.status)) throw new FouladError("conflict", `Delivery is ${d.status}`, { reason: "not_retryable" })
  const [w] = await reg(c).listAppWebhooks({ id: d.webhook_id, tenant_id: tenantId }, { take: 1 })
  if (w?.status === "disabled" && w.disabled_reason === "too_many_failures") await reg(c).updateAppWebhooks({ id: w.id, status: "active", disabled_reason: null, consecutive_failures: 0 })
  const u = await reg(c).updateAppDeliveries({ id: d.id, status: "pending", next_attempt_at: now() })
  await logEvent(c, { id: d.installation_id, tenant_id: tenantId }, "delivery_retry", actor, { delivery_id: d.id })
  return { delivery: deliveryView(u) }
}

/** Calls the app's declared health endpoint (GET, 5 s) and records the result. At most once per 30 s. */
export async function checkHealth(c: C, tenantId: string, id: string, o: { fetcher?: (url: string, init: any) => Promise<{ status: number }>; lookup?: (h: string) => Promise<{ address: string }[]> } = {}) {
  const i = await getInstallation(c, tenantId, id)
  const m = await manifestOf(c, i)
  const recent = i.health_detail?.checked_at && Date.now() - new Date(i.health_detail.checked_at).getTime() < 30_000
  let check_ok: boolean | null = i.health_detail?.check_ok ?? null
  let detail: Record<string, unknown> = {}
  if (m.endpoints?.health_path && !recent && i.status === "active") {
    const url = new URL(m.endpoints.health_path, m.endpoints.base_url).toString()
    try {
      await assertDeliverableUrl(url, o.lookup)
      const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 5000)
      try {
        const res = await (o.fetcher ?? ((u: string, init: any) => fetch(u, init)))(url, { method: "GET", redirect: "manual", signal: ctrl.signal, headers: { "user-agent": "Sedra-Health/1" } })
        check_ok = res.status >= 200 && res.status < 300
        detail = { checked_at: now().toISOString(), check_status: res.status }
      } finally { clearTimeout(tm) }
    } catch (e: any) {
      check_ok = false
      detail = { checked_at: now().toISOString(), check_error: e?.name === "AbortError" ? "timeout" : String(e?.message ?? e).slice(0, 200) }
    }
  }
  const updated = (await refreshHealth(c, i.id, tenantId, { check_ok, detail })) ?? i
  const recentFailures = await reg(c).listAppDeliveries({ installation_id: i.id, tenant_id: tenantId, status: ["pending", "dead"] }, { take: 10, order: { created_at: "DESC" } })
  return {
    installation_id: i.id, status: updated.health_status, checked_at: updated.health_checked_at, detail: updated.health_detail,
    failing_deliveries: recentFailures.filter((d: any) => d.attempts > 0).map(deliveryView),
    hints: hintsFor(updated, recentFailures),
  }
}

function hintsFor(i: any, failures: any[]) {
  const out: string[] = []
  if (i.status !== "active") out.push(`The app is ${i.status}; it receives no events until activated.`)
  if (i.health_detail?.webhook_disabled) out.push("Webhook deliveries were disabled after repeated failures. Fix the app's endpoint, then retry a delivery to re-enable it.")
  if (failures.some((d: any) => d.last_status_code === 401 || d.last_status_code === 403)) out.push("The app rejected Sedra's signature: the developer should check the webhook signing secret.")
  if (failures.some((d: any) => d.last_error === "timeout")) out.push("The app's endpoint did not answer within 10 seconds.")
  if (failures.some((d: any) => (d.last_status_code ?? 0) >= 500)) out.push("The app's server returned errors (5xx). Contact the app's support.")
  if (i.health_detail?.check_ok === false) out.push("The app's health endpoint is not answering correctly.")
  return out
}

export async function installationDetails(c: C, tenantId: string, id: string) {
  const i = await getInstallation(c, tenantId, id)
  const m = await manifestOf(c, i)
  const g = await grantsOf(c, i)
  const creds = await reg(c).listAppCredentials({ installation_id: i.id, tenant_id: tenantId }, { take: 50 })
  const whs = await reg(c).listAppWebhooks({ installation_id: i.id, tenant_id: tenantId }, { take: 5 })
  const events = await reg(c).listAppInstallationEvents({ installation_id: i.id, tenant_id: tenantId }, { take: 20, order: { created_at: "DESC" } })
  return {
    ...installationView(i),
    name: m.name, developer: m.developer.name, readiness: await readiness(c, i, m),
    granted: { role: m.permissions.role, scopes: g.scopes, events: g.events },
    grants: g.rows.map((r: any) => ({ kind: r.kind, key: r.key, sensitive: r.sensitive, granted_by: r.granted_by, granted_at: r.created_at })),
    credentials: creds.map((x: any) => ({ field: x.field, fingerprint: x.fingerprint, updated_at: x.updated_at })),
    webhooks: whs.map((w: any) => ({ id: w.id, url: w.url, events: w.events, status: w.status, consecutive_failures: w.consecutive_failures, disabled_reason: w.disabled_reason })),
    history: events.map((e: any) => ({ kind: e.kind, actor: e.actor, detail: e.detail, at: e.created_at })),
  }
}

export async function listInstallations(c: C, tenantId: string, f: { status?: string } = {}) {
  const rows = await reg(c).listAppInstallations({ tenant_id: tenantId, ...(f.status ? { status: f.status } : { status: ["pending_configuration", "inactive", "active", "deactivated", "suspended"] }) }, { take: 200, order: { created_at: "DESC" } })
  const native: any[] = []
  for (const fp of FIRST_PARTY_APPS.filter((x) => x.availability !== "planned")) {
    const state = await nativeState(c, tenantId, fp.native.binding)
    if (state === "active" || state === "set_up") native.push({ app: fp.manifest.slug, name: fp.manifest.name, native: true, state, screen: fp.native.screen })
  }
  return { installations: rows.map((i: any) => installationView(i)), native }
}

/* --------------------------------------------------------------------------------- private merchant apps */

/**
 * A business registers its own app (built by its own developer): the manifest is validated, stored as a private
 * app owned by the business and immediately installable there only. A new manifest version of the same slug
 * becomes the latest version; installations move to it with an explicit upgrade.
 */
export async function registerPrivateApp(c: C, actor: Actor, tenantId: string, manifestInput: unknown) {
  const v = validateManifest(manifestInput)
  if (!v.ok) throw new FouladError("invalid_input", "The manifest is not valid", { issues: v.issues })
  const m = v.manifest
  if (m.distribution !== "private") throw new FouladError("invalid_input", "Only private apps can be registered by a business; public apps are submitted through the developer portal", { reason: "not_private" })
  if (m.delivery === "native") throw new FouladError("invalid_input", "native delivery is reserved for Sedra", { reason: "native_reserved" })
  if (firstPartyBySlug(m.slug)) throw new FouladError("conflict", "This slug is reserved", { reason: "slug_taken" })
  const r = reg(c)
  let [app] = await r.listApps({ slug: m.slug }, { take: 1 })
  if (app && app.owner_tenant_id !== tenantId) throw new FouladError("conflict", "This slug is taken", { reason: "slug_taken" })
  if (!app) app = await r.createApps({ slug: m.slug, name: m.name, category: m.category, distribution: "private", owner_tenant_id: tenantId, developer: m.developer, status: "published", created_by: actor.id })
  const [dup] = await r.listAppVersions({ app_id: app.id, version: m.version }, { take: 1 })
  if (dup) {
    if (dup.manifest_hash === manifestHash(m)) return { app: { id: app.id, slug: app.slug }, version: { id: dup.id, version: dup.version }, unchanged: true }
    throw new FouladError("conflict", "This version already exists with a different manifest; raise the version number", { reason: "version_exists" })
  }
  const ver = await r.createAppVersions({ app_id: app.id, version: m.version, manifest: m, manifest_hash: manifestHash(m), status: "published", published_at: now() })
  await r.updateApps({ id: app.id, latest_version_id: ver.id, name: m.name, category: m.category, developer: m.developer })
  return { app: { id: app.id, slug: app.slug }, version: { id: ver.id, version: ver.version }, unchanged: false }
}

/** People only: issues (or rotates) the private app's Sedra API key and returns the webhook signing secret, once. */
export async function issueAppCredential(c: C, actor: Actor, tenantId: string, id: string) {
  if (actor.type !== "user") throw new FouladError("forbidden", "Credentials are issued to a person in the Sedra app")
  const i = await getInstallation(c, tenantId, id)
  const m = await manifestOf(c, i)
  if (m.distribution !== "private") throw new FouladError("conflict", "Public apps receive their credential through the developer's OAuth connection", { reason: "oauth_delivery" })
  if (i.status !== "active") throw new FouladError("conflict", "Activate the app first", { reason: "not_active" })
  const out: Record<string, unknown> = { installation_id: i.id, warning: "Store these values now. They cannot be shown again; issuing again replaces the API key." }
  if (i.api_client_id) {
    const s = generateSecret("int")
    await c.resolve(TENANT_MODULE).updateApiClients({ id: i.api_client_id, key_prefix: s.prefix, key_hash: s.hash })
    out.api_key = s.token
    out.api_key_prefix = s.prefix
  }
  const [w] = await reg(c).listAppWebhooks({ installation_id: i.id, tenant_id: tenantId }, { take: 1 })
  if (w) { out.webhook_signing_secret = openWebhookSecret(w.secret_box, w.secret_key_id, tenantId, i.id); out.webhook_url = w.url }
  await logEvent(c, i, "credential_issued", actor, { api_key: !!out.api_key, webhook_secret: !!w })
  return out
}
