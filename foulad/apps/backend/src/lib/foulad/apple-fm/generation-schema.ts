import { z } from "zod"
import { Section, THEMES, themeOf, type Theme } from "../website"
import { manifestOf } from "../themes"
import { GENERATABLE_SECTIONS, itemsMax, limitsFor, numberMax, textMax, type GenerationLimits } from "./limits"
import { CampaignOverlayDraft, CopyDraft, MEDIA_ID_PATTERN, ON_DEVICE_LOCALES, type GenerationTarget } from "./shapes"

/**
 * Guided-generation schemas for on-device AI (Apple Foundation Models via DynamicGenerationSchema in the Sedra app;
 * docs/contracts/apple-fm.md). Derived from the live website schema with z.toJSONSchema, exactly like website.schema,
 * then narrowed for mobile-first output: the theme's sections that a model may generate, tighter text lengths and
 * item counts, light animations only, links inside the store or https, and images only by media library id.
 *
 * The JSON Schema uses a small keyword subset that maps onto DynamicGenerationSchema: type, properties, required,
 * additionalProperties:false, enum, const, items, minItems, maxItems, minimum, maximum, maxLength, pattern, anyOf.
 * No $ref, no defaults, no formats. maxLength is advisory for the device (it has no length guide);
 * POST website/validate enforces every limit.
 */
export const GENERATION_SCHEMA_VERSION = 1

type J = Record<string, any>
const LINK_PATTERN = "^(/[^\\s]*|https://[^\\s]+)$"
const MEDIA_ID: J = { type: "string", pattern: MEDIA_ID_PATTERN, description: "Media library asset id (from the media tools); never a URL" }

const isLocalizedSchema = (s: J) => s?.type === "object" && s.properties && Object.keys(s.properties).every((k) => k === "en" || k === "ar") && "en" in s.properties

/** Narrows one z.toJSONSchema node in place (see module comment). `ctx` is the section type or nested place. */
function narrow(s: J, ctx: string, l: GenerationLimits): J {
  if (!s || typeof s !== "object") return s
  delete s.$schema
  delete s.default
  delete s.format
  if (s.oneOf) { s.anyOf = s.oneOf; delete s.oneOf }
  if (s.anyOf) s.anyOf = s.anyOf.map((x: J) => narrow(x, ctx, l))
  if (s.type !== "object" || !s.properties) return s
  const props: J = {}
  const required = new Set<string>(s.required ?? [])
  for (const [k, v0] of Object.entries<J>(s.properties)) {
    let v = v0
    if (k === "anchor") { required.delete(k); continue }
    if (k === "image_url" || (k === "url" && ctx.endsWith(".images"))) {
      const nk = k === "url" ? "media_id" : "image_media_id"
      props[nk] = { ...MEDIA_ID }
      if (required.has(k)) { required.delete(k); required.add(nk) }
      continue
    }
    if (isLocalizedSchema(v)) {
      const max = textMax(l, ctx, k)
      for (const lang of Object.keys(v.properties)) { delete v.properties[lang].default; if (max != null) v.properties[lang].maxLength = Math.min(v.properties[lang].maxLength ?? max, max) }
      props[k] = v
      continue
    }
    if (k === "href") { props[k] = { type: "string", maxLength: Math.min(v.maxLength ?? 300, 300), pattern: v.pattern ?? LINK_PATTERN }; continue }
    if (k === "style" && v.properties?.animation) v.properties.animation = { type: "string", enum: [...l.animations] }
    if (v.type === "array") {
      const max = itemsMax(l, ctx, k)
      if (max != null) v.maxItems = Math.min(v.maxItems ?? max, max)
      if (v.items) v.items = narrow(v.items, `${ctx}.${k}`, l)
    } else if (v.type === "integer" || v.type === "number") {
      const max = numberMax(l, ctx, k)
      if (max != null) v.maximum = Math.min(v.maximum ?? max, max)
      delete v.default
    } else if (v.type === "object") v = narrow(v, k === "cta" || k === "cta_secondary" ? `${ctx}.cta` : `${ctx}.${k}`, l)
    else v = narrow(v, ctx, l)
    props[k] = v
  }
  s.properties = props
  s.required = [...required].filter((k) => k in props)
  if (!s.required.length) delete s.required
  s.additionalProperties = false
  return s
}

const js = (x: z.ZodTypeAny): J => JSON.parse(JSON.stringify(z.toJSONSchema(x, { target: "draft-2020-12", io: "input", unrepresentable: "any" })))

/** Section types a model may generate for this theme (theme support AND generatable). */
export function generatableSections(theme: Theme): string[] {
  return GENERATABLE_SECTIONS.filter((t) => theme.sections.includes(t))
}

function sectionSchemas(theme: Theme, l: GenerationLimits): J[] {
  const options: z.ZodTypeAny[] = (Section as any).options
  const allowed = new Set(generatableSections(theme))
  return options
    .map((o) => ({ o, type: (o as any).shape.type.value as string }))
    .filter((x) => allowed.has(x.type))
    .map((x) => narrow(js(x.o), x.type, l))
}

/** The guided-generation contract for a target and theme. Deterministic and side-effect free. */
export function generationSchema(target: GenerationTarget, themeId?: string | null) {
  const theme = (themeId ? themeOf(themeId) : THEMES[0]) ?? null
  if (!theme) return null
  // Limits come from the theme manifest (D4, themes/manifests): it can tighten the mobile-first defaults, never loosen them.
  const manifest = manifestOf(theme.id) ?? null
  const l = limitsFor(manifest)
  const sections = sectionSchemas(theme, l)
  const L = (max: number) => ({ type: "object", properties: { en: { type: "string", maxLength: max }, ar: { type: "string", maxLength: max } }, additionalProperties: false })
  let schema: J
  if (target === "site") {
    schema = {
      type: "object",
      properties: {
        announcement: L(l.announcement_max_chars),
        seo: { type: "object", properties: { title: L(textMax(l, "seo", "title")!), description: L(textMax(l, "seo", "description")!) }, additionalProperties: false },
        home: { type: "object", properties: { sections: { type: "array", minItems: 1, maxItems: l.home_sections_max, items: { anyOf: sections } } }, required: ["sections"], additionalProperties: false },
      },
      required: ["home"],
      additionalProperties: false,
    }
  } else if (target === "section") schema = { anyOf: sections }
  else if (target === "campaign_overlay") schema = narrow(js(CampaignOverlayDraft), "overlay", l)
  else schema = narrow(js(CopyDraft), "copy", l)
  return {
    generation_version: GENERATION_SCHEMA_VERSION,
    format_version: 2,
    target,
    theme: { id: theme.id, version: theme.version, manifest_version: manifest?.version ?? null },
    on_device_locales: [...ON_DEVICE_LOCALES],
    allowed_sections: target === "site" || target === "section" ? generatableSections(theme) : [],
    limits: l,
    schema,
    instructions: {
      en: [
        "Write for a mobile-first store: short, specific, commercially useful. No filler, no invented facts.",
        "Never invent prices, discounts, stock, delivery promises, reviews, testimonials, statistics or contact details; read them with the tools.",
        "Products, categories and services only by the ids the tools return. Images only by media library id.",
        "Plain text only: no HTML, CSS, scripts, templates or markdown. Links: store paths such as /products or https.",
        "Write English. Leave Arabic empty: it comes from the curated templates or the merchant.",
      ].join(" "),
    },
    validate: { method: "POST", path: "/sedra/app/businesses/{tenant}/website/validate", body: { target, patch: "<the generated object>", theme_id: theme.id, if_revision: "<draft_revision>", assisted_by: "on_device" } },
    notes: [
      "maxLength is not enforced by the device model; validate enforces every limit and returns JSON-pointer issues.",
      "A valid validate result carries normalized_patch (media ids resolved to library URLs); send it to POST website/draft with assisted_by. Nothing is published: publishing stays an approval.",
      "Site patches replace whole top-level keys: send the full home.sections array, keeping sections the merchant already has.",
    ],
  }
}
