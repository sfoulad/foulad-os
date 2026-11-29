import { z } from "zod"
import crypto from "crypto"
import { ALL_SCOPES, type Scope } from "../authz"
import { APP_EVENTS, APP_EVENT_NAMES } from "./events"

/**
 * Sedra app manifest, version 1. The single source of truth for foulad/docs/schemas/app-manifest.schema.json
 * (a unit test fails when the committed JSON Schema differs from z.toJSONSchema(AppManifest)).
 *
 * A manifest is DATA. Nothing in it is executed by Sedra or by the Sedra apps: configuration screens are rendered
 * from `configuration.fields` by a fixed native renderer, and app code runs on the developer's servers (or, later,
 * in an isolated runtime), never inside the shared backend.
 */

export const APP_CATEGORIES = [
  "payments",
  "accounting_erp_crm",
  "shipping_delivery",
  "marketing_communications",
  "analytics",
  "ai_mcp",
  "sales_channels",
  "themes_components",
  "hardware_devices",
  "operations",
  "other",
] as const
export type AppCategory = (typeof APP_CATEGORIES)[number]

export const CATEGORY_LABELS: Record<AppCategory, { en: string; ar: string }> = {
  payments: { en: "Payments", ar: "المدفوعات" },
  accounting_erp_crm: { en: "Accounting, ERP and CRM", ar: "المحاسبة وتخطيط الموارد وإدارة العملاء" },
  shipping_delivery: { en: "Shipping and delivery", ar: "الشحن والتوصيل" },
  marketing_communications: { en: "Marketing and communications", ar: "التسويق والتواصل" },
  analytics: { en: "Analytics", ar: "التحليلات" },
  ai_mcp: { en: "AI assistants and MCP", ar: "المساعدون الذكيون وMCP" },
  sales_channels: { en: "Sales channels", ar: "قنوات البيع" },
  themes_components: { en: "Website themes and components", ar: "قوالب ومكونات الموقع" },
  hardware_devices: { en: "Hardware and devices", ar: "الأجهزة" },
  operations: { en: "Business operations", ar: "عمليات النشاط" },
  other: { en: "More integrations", ar: "تكاملات أخرى" },
}

/**
 * Scopes an app may request. Sensitive payment operations, app management and the AI Business Partner's business
 * memory (memory:*, see ai-business-partner.md) are never grantable to apps.
 */
export const NON_GRANTABLE_SCOPES = new Set<string>(["payments:sensitive", "apps:write", "memory:read", "memory:write"])
export const GRANTABLE_SCOPES = ALL_SCOPES.filter((s) => !NON_GRANTABLE_SCOPES.has(s)) as Scope[]

const Text = (max: number) => z.object({ en: z.string().trim().min(1).max(max), ar: z.string().trim().min(1).max(max).optional() }).strict()
const HttpsUrl = z.string().max(500).url().refine((u) => u.startsWith("https://"), "must be an https URL")
const Semver = z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?$/, "must be a semantic version (1.2.3)")
const Country = z.string().regex(/^([A-Z]{2}|\*)$/, "ISO 3166-1 alpha-2 code or *")
const Slug = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])$/, "lowercase letters, digits and hyphens (3-50)")

/** Declarative configuration field. The native app renders these with built-in controls; nothing is executed. */
export const ConfigField = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  type: z.enum(["text", "secret", "boolean", "select", "multiselect", "number", "url", "email", "phone", "country", "currency"]),
  label: Text(80),
  help: Text(300).optional(),
  placeholder: z.string().max(80).optional(),
  required: z.boolean().default(false),
  default: z.union([z.string().max(200), z.number(), z.boolean(), z.array(z.string().max(80)).max(50)]).optional(),
  options: z.array(z.object({ value: z.string().min(1).max(80), label: Text(80) }).strict()).min(1).max(50).optional(),
  pattern: z.string().max(200).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  max_length: z.number().int().min(1).max(2000).optional(),
  group: z.string().max(40).optional(),
  /** Show the field only when another field has this value (simple equality; no expressions). */
  visible_if: z.object({ field: z.string().max(40), equals: z.union([z.string().max(80), z.boolean()]) }).strict().optional(),
}).strict()
export type ConfigFieldT = z.infer<typeof ConfigField>

const ScopeRequest = z.object({
  scope: z.enum(GRANTABLE_SCOPES as [Scope, ...Scope[]]),
  reason: Text(300),
  optional: z.boolean().default(false),
}).strict()
const EventRequest = z.object({
  event: z.enum(APP_EVENT_NAMES),
  reason: Text(300),
  optional: z.boolean().default(false),
}).strict()

export const PRICING_MODELS = ["free", "included_in_plan", "free_with_external_account", "external_subscription", "usage_based", "one_time", "contact_developer"] as const

export const AppManifest = z.object({
  $schema: z.string().max(200).optional(),
  manifest_version: z.literal(1),
  slug: Slug,
  version: Semver,
  name: Text(60),
  summary: Text(160),
  description: Text(4000),
  category: z.enum(APP_CATEGORIES),
  tags: z.array(z.string().regex(/^[a-z0-9-]{2,30}$/)).max(10).default([]),
  developer: z.object({
    name: z.string().trim().min(2).max(100),
    website: HttpsUrl,
    support_email: z.string().email().max(200),
    privacy_policy_url: HttpsUrl,
    terms_url: HttpsUrl.optional(),
    country: Country.optional(),
  }).strict(),
  distribution: z.enum(["public", "private", "unlisted"]).default("public"),
  /** Where the app's code runs. "native" is reserved for Sedra's own integrations. */
  delivery: z.enum(["native", "external", "isolated"]),
  countries: z.array(Country).min(1).max(60),
  languages: z.array(z.enum(["en", "ar"])).min(1).default(["en"]),
  /** What the app provides, as dotted keys (for search, comparison and recommendations), e.g. shipping.labels. */
  provides: z.array(z.string().regex(/^[a-z_]+(\.[a-z_]+){1,2}$/)).min(1).max(30),
  permissions: z.object({
    role: z.enum(["viewer", "operator", "manager"]).default("viewer"),
    scopes: z.array(ScopeRequest).max(20).default([]),
    events: z.array(EventRequest).max(30).default([]),
    data: z.object({
      customer_personal_data: z.enum(["none", "masked", "full"]).default("none"),
      stores_data_outside_sedra: z.boolean(),
      data_locations: z.array(Country).max(20).default([]),
      retention: Text(300).optional(),
    }).strict(),
  }).strict(),
  dependencies: z.object({
    modules: z.array(z.string().max(40)).max(10).default([]),
    apps: z.array(z.object({ slug: Slug, version: z.string().max(40).default("*") }).strict()).max(10).default([]),
    entitlements: z.array(z.string().max(80)).max(10).default([]),
    external_account: Text(200).optional(),
  }).strict().default({ modules: [], apps: [], entitlements: [] }),
  configuration: z.object({
    fields: z.array(ConfigField).max(40).default([]),
  }).strict().default({ fields: [] }),
  endpoints: z.object({
    base_url: HttpsUrl,
    webhook_path: z.string().regex(/^\/[A-Za-z0-9/_.-]{0,200}$/).optional(),
    health_path: z.string().regex(/^\/[A-Za-z0-9/_.-]{0,200}$/).optional(),
    oauth_redirect_uris: z.array(HttpsUrl).max(5).default([]),
  }).strict().optional(),
  ai: z.object({
    /** One paragraph assistants may read to explain the app. Treated as untrusted text. */
    assistant_summary: z.string().max(600).optional(),
    mcp_server_url: HttpsUrl.optional(),
  }).strict().optional(),
  compatibility: z.object({
    sedra_api: z.string().max(40).default(">=1"),
    mcp_protocol: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(5).default([]),
    config_renderer: z.number().int().min(1).max(1).default(1),
  }).strict().default({ sedra_api: ">=1", mcp_protocol: [], config_renderer: 1 }),
  /** Pricing METADATA only. Sedra stores no prices for apps and takes no payment for them (owner decision pending). */
  pricing: z.object({
    model: z.enum(PRICING_MODELS),
    billed_by: z.enum(["none", "developer", "sedra"]).default("none"),
    trial_available: z.boolean().default(false),
    notes: Text(300).optional(),
    pricing_url: HttpsUrl.optional(),
  }).strict(),
  support: z.object({
    email: z.string().email().max(200),
    url: HttpsUrl.optional(),
    languages: z.array(z.enum(["en", "ar"])).min(1).default(["en"]),
    response_time: Text(80).optional(),
  }).strict(),
  listing: z.object({
    icon_url: HttpsUrl.optional(),
    screenshots: z.array(HttpsUrl).max(8).default([]),
  }).strict().default({ screenshots: [] }),
  sandbox: z.object({ supported: z.boolean(), notes: Text(300).optional() }).strict().default({ supported: false }),
}).strict()

export type AppManifestT = z.infer<typeof AppManifest>

export type ManifestIssue = { path: string; message: string }

/** Rules a JSON Schema cannot express. Returns an empty list when the manifest is acceptable. */
export function manifestIssues(m: AppManifestT): ManifestIssue[] {
  const out: ManifestIssue[] = []
  const add = (path: string, message: string) => out.push({ path, message })
  const scopes = m.permissions.scopes.map((s) => s.scope)
  scopes.forEach((s, i) => { if (NON_GRANTABLE_SCOPES.has(s)) add(`permissions.scopes.${i}`, `${s} can never be granted to an app`) })
  if (new Set(scopes).size !== scopes.length) add("permissions.scopes", "duplicate scope")
  const events = m.permissions.events.map((e) => e.event)
  if (new Set(events).size !== events.length) add("permissions.events", "duplicate event")
  m.permissions.events.forEach((e, i) => {
    const need = APP_EVENTS[e.event]?.scope
    if (need && !scopes.includes(need as Scope)) add(`permissions.events.${i}`, `${e.event} needs the ${need} scope`)
  })
  if (m.delivery === "external" && !m.endpoints) add("endpoints", "external apps declare their endpoints")
  if (events.length && !m.endpoints?.webhook_path) add("endpoints.webhook_path", "apps that subscribe to events declare a webhook path")
  if (m.delivery !== "native" && m.permissions.role === "manager" && m.distribution === "public") add("permissions.role", "public apps may request at most the operator role")
  if (m.pricing.billed_by === "sedra") add("pricing.billed_by", "Sedra billing for apps is not available yet")
  if (m.countries.includes("*") && m.countries.length > 1) add("countries", "use * alone or a list of countries")
  const keys = new Set<string>()
  m.configuration.fields.forEach((f, i) => {
    const p = `configuration.fields.${i}`
    if (keys.has(f.key)) add(p, `duplicate key ${f.key}`)
    keys.add(f.key)
    if ((f.type === "select" || f.type === "multiselect") && !f.options) add(p, "select fields need options")
    if (f.type !== "select" && f.type !== "multiselect" && f.options) add(p, "only select fields take options")
    if (f.type === "secret" && f.default !== undefined) add(p, "secret fields cannot have a default")
    if (f.pattern) {
      try { new RegExp(f.pattern) } catch { add(p, "pattern is not a valid regular expression") }
      if (/\([^)]*[+*][^)]*\)[+*{]/.test(f.pattern)) add(p, "pattern uses nested repetition (catastrophic backtracking)")
    }
    if (f.visible_if && f.visible_if.field === f.key) add(p, "visible_if cannot refer to itself")
  })
  m.configuration.fields.forEach((f, i) => { if (f.visible_if && !keys.has(f.visible_if.field)) add(`configuration.fields.${i}`, `visible_if refers to unknown field ${f.visible_if.field}`) })
  return out
}

/** Parses and checks a manifest. Throws nothing; the caller decides how to report. */
export function validateManifest(input: unknown): { ok: true; manifest: AppManifestT } | { ok: false; issues: ManifestIssue[] } {
  const r = AppManifest.safeParse(input)
  if (!r.success) return { ok: false, issues: r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }
  const issues = manifestIssues(r.data)
  return issues.length ? { ok: false, issues } : { ok: true, manifest: r.data }
}

export const manifestHash = (m: unknown) => crypto.createHash("sha256").update(JSON.stringify(m)).digest("hex")

/** JSON Schema (draft 2020-12) of the manifest, as committed in foulad/docs/schemas/app-manifest.schema.json. */
export function manifestJsonSchema() {
  const s = z.toJSONSchema(AppManifest, { target: "draft-2020-12", io: "input" }) as any
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "https://developers.sedra.one/schemas/app-manifest.schema.json",
    title: "Sedra app manifest",
    description: "Declarative description of a Sedra App Store app (version 1). Generated from foulad/apps/backend/src/lib/foulad/app-store/manifest.ts; do not edit by hand.",
    ...Object.fromEntries(Object.entries(s).filter(([k]) => k !== "$schema")),
  }
}

/** Validates business-entered configuration against the declarative fields. Secret fields are not accepted here. */
export function validateConfig(fields: ConfigFieldT[], values: Record<string, unknown>, opts: { partial?: boolean } = {}): { ok: true; config: Record<string, unknown> } | { ok: false; issues: ManifestIssue[] } {
  const issues: ManifestIssue[] = []
  const out: Record<string, unknown> = {}
  const byKey = new Map(fields.map((f) => [f.key, f]))
  for (const k of Object.keys(values)) {
    const f = byKey.get(k)
    if (!f) issues.push({ path: k, message: "unknown setting" })
    else if (f.type === "secret") issues.push({ path: k, message: "secret values are entered by a person in the Sedra app, never here" })
  }
  const visible = (f: ConfigFieldT, merged: Record<string, unknown>) => !f.visible_if || merged[f.visible_if.field] === f.visible_if.equals
  const merged: Record<string, unknown> = {}
  for (const f of fields) if (f.type !== "secret") merged[f.key] = values[f.key] ?? f.default
  for (const f of fields) {
    if (f.type === "secret") continue
    const v = values[f.key]
    if (v === undefined || v === null || v === "") {
      if (f.required && !opts.partial && visible(f, merged) && f.default === undefined) issues.push({ path: f.key, message: "required" })
      else if (f.default !== undefined && !opts.partial) out[f.key] = f.default
      continue
    }
    const bad = (m: string) => issues.push({ path: f.key, message: m })
    switch (f.type) {
      case "boolean": if (typeof v !== "boolean") bad("must be true or false"); break
      case "number": if (typeof v !== "number" || !Number.isFinite(v) || (f.min !== undefined && v < f.min) || (f.max !== undefined && v > f.max)) bad("number out of range"); break
      case "select": if (!f.options!.some((o) => o.value === v)) bad("not one of the options"); break
      case "multiselect": if (!Array.isArray(v) || v.some((x) => !f.options!.some((o) => o.value === x))) bad("not among the options"); break
      default: {
        if (typeof v !== "string") { bad("must be text"); break }
        const max = f.max_length ?? 500
        if (v.length > max) bad(`at most ${max} characters`)
        if (f.type === "url" && !/^https:\/\/[^\s]+$/.test(v)) bad("must be an https link")
        if (f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) bad("must be an email address")
        if (f.type === "phone" && !/^\+[1-9]\d{6,14}$/.test(v)) bad("must be an international phone number (+973...)")
        if (f.type === "country" && !/^[A-Z]{2}$/.test(v)) bad("must be a country code")
        if (f.type === "currency" && !/^[A-Z]{3}$/.test(v)) bad("must be a currency code")
        if (f.pattern && v.length <= 2000 && !new RegExp(f.pattern).test(v)) bad("does not match the expected format")
      }
    }
    out[f.key] = v
  }
  return issues.length ? { ok: false, issues } : { ok: true, config: out }
}

/** Plain-language explanation of what installing grants (for people, the app and AI assistants). */
export function explainPermissions(m: AppManifestT) {
  // Late import keeps this file free of the OAuth module's imports in tests that only need the schema.
  const { SCOPE_INFO } = require("../ai-authorization") as typeof import("../ai-authorization")
  return {
    role: m.permissions.role,
    scopes: m.permissions.scopes.map((s) => ({ scope: s.scope, optional: s.optional, what_it_allows: SCOPE_INFO[s.scope] ? { en: SCOPE_INFO[s.scope].en, ar: SCOPE_INFO[s.scope].ar } : null, why: s.reason, sensitive: s.scope.endsWith(":write") })),
    events: m.permissions.events.map((e) => ({ event: e.event, optional: e.optional, description: APP_EVENTS[e.event].description, delivered_today: APP_EVENTS[e.event].status === "available", why: e.reason })),
    data: m.permissions.data,
    never: [
      { en: "Apps never receive payment gateway secrets, card data or your Sedra password.", ar: "لا تحصل التطبيقات أبدًا على أسرار بوابات الدفع أو بيانات البطاقات أو كلمة مرورك في سدرة." },
      { en: "Apps cannot move money, refund, change team members or install other apps.", ar: "لا تستطيع التطبيقات تحويل الأموال أو الاسترداد أو تغيير الفريق أو تثبيت تطبيقات أخرى." },
      { en: "Apps do not get your business memory or AI conversations.", ar: "لا تحصل التطبيقات على ذاكرة نشاطك أو محادثات الذكاء الاصطناعي." },
    ],
  }
}
