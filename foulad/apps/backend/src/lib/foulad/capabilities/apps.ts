import { z } from "zod"
import { defineCapability } from "../registry"
import { FouladError } from "../errors"
import { hasRole, type Role } from "../authz"
import { APP_CATEGORIES, validateManifest, manifestJsonSchema } from "../app-store/manifest"
import { APP_EVENTS } from "../app-store/events"
import {
  activate, appDetails, catalog, checkHealth, compareApps, configure, deactivate, install, installPreview, installationDetails,
  listDeliveries, listInstallations, recommendApps, registerPrivateApp, retryDelivery, sendTestEvent, uninstall, updatePermissions,
  upgrade, upgradePreview,
} from "../app-store/installations"

/**
 * Sedra App Store capabilities (MCP tools apps_*). Discovery, comparison, recommendations, health and
 * troubleshooting are open to assistants with apps:read. Every change to what an app may do in a business
 * (install, settings, activation, permissions, version, deactivation, removal, registering a private app) is a
 * proposal for AI assistants: it becomes an approval request and runs as the approving person, whose own role is
 * checked here (owner for installs, permissions and removal). Secrets and the app's own credential are entered and
 * issued only in the Sedra app (people-only routes), never through a capability, so they never reach audit logs,
 * idempotency records or AI.
 */
const Slug = z.string().regex(/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/)
const Id = z.string().min(5).max(64)
const ScopeList = z.array(z.string().max(40)).max(20)
const EventList = z.array(z.string().max(60)).max(30)

const need = (ctx: any, role: Role, what: string) => {
  if (!hasRole(ctx.actor, ctx.tenantId, role)) throw new FouladError("forbidden", `Only a business ${role} can ${what}`, { reason: "role_required", role })
}

defineCapability({
  name: "apps.catalog.search",
  title: "Search the Sedra App Store",
  description: "Lists App Store apps and Sedra integrations offered in this business's country, with category, what each provides, pricing model (no prices), availability (available, preview, planned) and whether this business already uses it. Filter by text, category or a provides key such as shipping or payments.accept.",
  action: "read", scope: "apps:read", minRole: "viewer", tenantScoped: true, returnsUntrustedContent: true,
  input: z.object({ q: z.string().max(80).optional(), category: z.enum(APP_CATEGORIES).optional(), provides: z.string().max(60).optional(), country: z.string().regex(/^[A-Z]{2}$/).optional(), include_planned: z.boolean().default(false) }).strict(),
  handler: (ctx, i) => catalog(ctx.container, ctx.tenantId!, i),
})

defineCapability({
  name: "apps.catalog.get",
  title: "App details, permissions and costs",
  description: "One app's full listing: description, developer, support, countries, dependencies, compatibility, the permissions it asks for explained in plain language (and what apps can never do), the data it keeps outside Sedra, its pricing model and the settings it needs. Use it to explain an app before proposing an install.",
  action: "read", scope: "apps:read", minRole: "viewer", tenantScoped: true, returnsUntrustedContent: true,
  input: z.object({ app: Slug }).strict(),
  handler: (ctx, i) => appDetails(ctx.container, ctx.tenantId!, i.app),
})

defineCapability({
  name: "apps.compare",
  title: "Compare apps",
  description: "Compares 2 to 5 apps side by side: what each provides, countries, pricing model, permissions and write access, customer data handling, external accounts needed, sandbox support and languages.",
  action: "read", scope: "apps:read", minRole: "viewer", tenantScoped: true, returnsUntrustedContent: true,
  input: z.object({ apps: z.array(Slug).min(2).max(5) }).strict(),
  handler: (ctx, i) => compareApps(ctx.container, ctx.tenantId!, i.apps),
})

defineCapability({
  name: "apps.recommend",
  title: "Recommend apps for a need",
  description: "Suggests catalog apps for a need described in words (for example 'deliver orders in Bahrain' or 'accept Apple Pay'), ranked by keyword match and availability, with the reason for each. Explain the options; the owner decides.",
  action: "read", scope: "apps:read", minRole: "viewer", tenantScoped: true, returnsUntrustedContent: true,
  input: z.object({ need: z.string().min(3).max(300), category: z.enum(APP_CATEGORIES).optional(), limit: z.number().int().min(1).max(10).default(5) }).strict(),
  handler: (ctx, i) => recommendApps(ctx.container, ctx.tenantId!, i.need, i),
})

defineCapability({
  name: "apps.installations.list",
  title: "Installed apps",
  description: "Apps installed in this business with status (pending_configuration, inactive, active, deactivated, suspended) and health, plus the Sedra integrations already set up (payment gateways, AI assistants, domains, modules).",
  action: "read", scope: "apps:read", minRole: "viewer", tenantScoped: true, returnsUntrustedContent: true,
  input: z.object({ status: z.enum(["pending_configuration", "inactive", "active", "deactivated", "suspended"]).optional() }).strict(),
  handler: (ctx, i) => listInstallations(ctx.container, ctx.tenantId!, i),
})

defineCapability({
  name: "apps.installations.get",
  title: "Installed app details",
  description: "One installation: granted permissions and who granted them, settings (secret values are never shown, only which are set), what is missing before activation, webhook endpoint and failures, health and history.",
  action: "read", scope: "apps:read", minRole: "viewer", tenantScoped: true, returnsUntrustedContent: true,
  input: z.object({ installation_id: Id }).strict(),
  handler: (ctx, i) => installationDetails(ctx.container, ctx.tenantId!, i.installation_id),
})

defineCapability({
  name: "apps.installations.health",
  title: "Check an installed app's health",
  description: "Checks the app's health endpoint (at most every 30 seconds) and webhook delivery failures, and returns the status (healthy, degraded, failing, unknown), the failing deliveries and plain-language hints for fixing sync problems.",
  action: "read", scope: "apps:read", minRole: "viewer", tenantScoped: true, openWorld: true,
  input: z.object({ installation_id: Id }).strict(),
  handler: (ctx, i) => checkHealth(ctx.container, ctx.tenantId!, i.installation_id),
})

defineCapability({
  name: "apps.deliveries.list",
  title: "App event deliveries",
  description: "Recent webhook deliveries to installed apps (event, attempts, HTTP status, error, next retry). Use it to troubleshoot sync failures.",
  action: "read", scope: "apps:read", minRole: "viewer", tenantScoped: true,
  input: z.object({ installation_id: Id.optional(), status: z.enum(["pending", "succeeded", "dead", "cancelled"]).optional(), limit: z.number().int().min(1).max(100).default(30) }).strict(),
  handler: (ctx, i) => listDeliveries(ctx.container, ctx.tenantId!, i),
})

defineCapability({
  name: "apps.manifest.validate",
  title: "Validate an app manifest",
  description: "Checks a Sedra app manifest (version 1) against the schema and the platform rules (grantable permissions, events, declarative settings) and lists every problem. Also returns the event catalog. Nothing is stored.",
  action: "read", scope: "apps:read", minRole: "viewer", tenantScoped: false,
  input: z.object({ manifest: z.record(z.string(), z.unknown()), include_schema: z.boolean().default(false) }).strict(),
  handler: async (_ctx, i) => {
    const r = validateManifest(i.manifest)
    return { valid: r.ok, issues: r.ok ? [] : r.issues, events: Object.entries(APP_EVENTS).map(([name, e]) => ({ name, ...e })), ...(i.include_schema ? { schema: manifestJsonSchema() } : {}) }
  },
})

/* ----------------------------------------------------------------- changes: approvals for AI assistants */

defineCapability({
  name: "apps.install",
  title: "Install an app",
  description: "Installs an App Store app in this business with the required permissions plus any optional ones listed (scopes, events) and optional non-secret settings. The app gets no access until it is activated. For assistants this is a proposal an owner approves in the Sedra app. Sedra integrations (payment gateways, AI assistants, domains, modules) are set up from their own screens instead.",
  action: "write", scope: "apps:write", minRole: "operator", tenantScoped: true, humanApproval: true,
  input: z.object({ app: Slug, version: z.string().max(40).optional(), scopes: ScopeList.optional(), events: EventList.optional(), config: z.record(z.string(), z.unknown()).optional() }).strict(),
  preview: (ctx, i) => installPreview(ctx.container, ctx.tenantId!, i),
  handler: async (ctx, i) => { need(ctx, "owner", "install apps"); return install(ctx.container, ctx.actor, ctx.tenantId!, i) },
})

defineCapability({
  name: "apps.installations.configure",
  title: "Change an installed app's settings",
  description: "Sets non-secret settings of an installed app, validated against the app's declared settings. Secret values (keys, passwords) are entered by a person in the Sedra app and are refused here. For assistants this is a proposal a manager or owner approves.",
  action: "write", scope: "apps:write", minRole: "operator", tenantScoped: true, humanApproval: true,
  input: z.object({ installation_id: Id, config: z.record(z.string(), z.unknown()) }).strict(),
  preview: async (_ctx, i) => ({ installation_id: i.installation_id, will_set: Object.keys(i.config) }),
  handler: async (ctx, i) => { need(ctx, "manager", "change app settings"); return configure(ctx.container, ctx.actor, ctx.tenantId!, i.installation_id, i.config) },
})

defineCapability({
  name: "apps.installations.activate",
  title: "Activate an installed app",
  description: "Turns an installed, fully configured app on: its scoped Sedra credential gets the granted permissions and it starts receiving events. For assistants this is a proposal an owner approves.",
  action: "write", scope: "apps:write", minRole: "operator", tenantScoped: true, humanApproval: true,
  input: z.object({ installation_id: Id }).strict(),
  preview: async (_ctx, i) => ({ installation_id: i.installation_id, will: "activate" }),
  handler: async (ctx, i) => { need(ctx, "owner", "activate apps"); return activate(ctx.container, ctx.actor, ctx.tenantId!, i.installation_id) },
})

defineCapability({
  name: "apps.installations.deactivate",
  title: "Pause an installed app",
  description: "Pauses an app: its Sedra credential stops working for this business at once and events stop. Settings and permissions are kept so it can be activated again. For assistants this is a proposal a manager or owner approves.",
  action: "write", scope: "apps:write", minRole: "operator", tenantScoped: true, humanApproval: true,
  input: z.object({ installation_id: Id, reason: z.string().max(300).optional() }).strict(),
  preview: async (_ctx, i) => ({ installation_id: i.installation_id, will: "deactivate" }),
  handler: async (ctx, i) => { need(ctx, "manager", "pause apps"); return deactivate(ctx.container, ctx.actor, ctx.tenantId!, i.installation_id, i.reason) },
})

defineCapability({
  name: "apps.installations.permissions.update",
  title: "Change an app's permissions",
  description: "Grants optional permissions the app requests or revokes optional ones (scopes and events). Required permissions cannot be revoked; pause or remove the app instead. Revocation applies to the app's credential immediately. For assistants this is a proposal an owner approves.",
  action: "write", scope: "apps:write", minRole: "operator", tenantScoped: true, humanApproval: true, destructive: true,
  input: z.object({ installation_id: Id, grant: z.object({ scopes: ScopeList.optional(), events: EventList.optional() }).strict().optional(), revoke: z.object({ scopes: ScopeList.optional(), events: EventList.optional() }).strict().optional() }).strict(),
  preview: async (_ctx, i) => ({ installation_id: i.installation_id, grant: i.grant ?? {}, revoke: i.revoke ?? {} }),
  handler: async (ctx, i) => { need(ctx, "owner", "change app permissions"); return updatePermissions(ctx.container, ctx.actor, ctx.tenantId!, i.installation_id, i) },
})

defineCapability({
  name: "apps.installations.upgrade",
  title: "Update an installed app to another version",
  description: "Moves an installation to the latest (or a given) version. If the new version asks for more permissions they are listed and need accept_new_permissions. For assistants this is a proposal an owner approves.",
  action: "write", scope: "apps:write", minRole: "operator", tenantScoped: true, humanApproval: true,
  input: z.object({ installation_id: Id, version: z.string().max(40).optional(), accept_new_permissions: z.boolean().default(false) }).strict(),
  preview: (ctx, i) => upgradePreview(ctx.container, ctx.tenantId!, i.installation_id, i.version),
  handler: async (ctx, i) => { need(ctx, "owner", "update apps"); return upgrade(ctx.container, ctx.actor, ctx.tenantId!, i.installation_id, i) },
})

defineCapability({
  name: "apps.uninstall",
  title: "Remove an app",
  description: "Removes an app from this business: its Sedra credential is revoked, stored secrets are deleted, permissions are revoked and events stop (the app is told it was removed). For assistants this is a proposal an owner approves.",
  action: "write", scope: "apps:write", minRole: "operator", tenantScoped: true, humanApproval: true, destructive: true,
  input: z.object({ installation_id: Id, reason: z.string().max(300).optional() }).strict(),
  preview: async (_ctx, i) => ({ installation_id: i.installation_id, will: "uninstall", irreversible: "The app's credential and stored secrets are deleted; installing again starts from scratch." }),
  handler: async (ctx, i) => { need(ctx, "owner", "remove apps"); return uninstall(ctx.container, ctx.actor, ctx.tenantId!, i.installation_id, i.reason) },
})

defineCapability({
  name: "apps.private.register",
  title: "Register a private app for this business",
  description: "Registers (or adds a new version of) a private app that only this business can install, from a Sedra app manifest with distribution private. Use apps_manifest_validate first. For assistants this is a proposal an owner approves.",
  action: "write", scope: "apps:write", minRole: "operator", tenantScoped: true, humanApproval: true,
  input: z.object({ manifest: z.record(z.string(), z.unknown()) }).strict(),
  preview: async (_ctx, i) => { const r = validateManifest(i.manifest); return r.ok ? { slug: r.manifest.slug, version: r.manifest.version, permissions: r.manifest.permissions } : { valid: false, issues: r.issues } },
  handler: async (ctx, i) => { need(ctx, "owner", "register private apps"); return registerPrivateApp(ctx.container, ctx.actor, ctx.tenantId!, i.manifest) },
})

/* ------------------------------------------------------------------------------ troubleshooting (direct) */

defineCapability({
  name: "apps.webhooks.test",
  title: "Send a test event to an app",
  description: "Sends a signed app.ping event to an active app's webhook now and returns the delivery result (sandbox testing and troubleshooting). Contains no business data.",
  action: "write", scope: "apps:write", minRole: "operator", tenantScoped: true, openWorld: true,
  input: z.object({ installation_id: Id }).strict(),
  preview: async (_ctx, i) => ({ installation_id: i.installation_id, will_send: "app.ping" }),
  handler: (ctx, i) => sendTestEvent(ctx.container, ctx.actor, ctx.tenantId!, i.installation_id),
})

defineCapability({
  name: "apps.deliveries.retry",
  title: "Retry an app event delivery",
  description: "Queues a failed or dead webhook delivery again (same event id, so the app can deduplicate). Re-enables a webhook that was disabled after repeated failures.",
  action: "write", scope: "apps:write", minRole: "operator", tenantScoped: true,
  input: z.object({ delivery_id: Id }).strict(),
  preview: async (_ctx, i) => ({ delivery_id: i.delivery_id, will: "retry" }),
  handler: (ctx, i) => retryDelivery(ctx.container, ctx.actor, ctx.tenantId!, i.delivery_id),
})
