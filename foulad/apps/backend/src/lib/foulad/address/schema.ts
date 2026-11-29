import { z } from "zod"
import { ADDRESS_MODULE } from "../../../modules/address"
import { FouladError } from "../errors"

/**
 * Country address schemas (Core configuration). Every Sedra surface (storefront checkout, Sedra Apple, merchant
 * branches, booking locations, POS, future Sedra Driver) reads the same schema, so a country is added or changed
 * here, never in each app. Code ships safe defaults; Platform Admin overrides per country (foulad_address_schema).
 */
type C = any
const Label = z.object({ en: z.string().max(80), ar: z.string().max(80) })
export const FieldDef = z.object({
  key: z.enum(["recipient_name", "phone", "area", "block", "road", "building", "flat", "floor", "instructions", "address_1", "address_2", "city", "province", "postal_code"]),
  label: Label,
  /** Purposes for which the field is mandatory: delivery (customer delivery), location (business branch / booking location). */
  required_for: z.array(z.enum(["delivery", "location", "profile"])).default([]),
  pattern: z.string().max(120).nullable().default(null),
  max: z.number().int().min(1).max(300).default(80),
  input: z.enum(["text", "numeric", "tel", "multiline"]).default("text"),
})
export const AddressSchema = z.object({
  country_code: z.string().regex(/^[a-z]{2}$/),
  name: Label,
  phone_country: z.string().regex(/^[A-Z]{2}$/),
  fields: z.array(FieldDef).min(1),
  /** Geographic reference unit used for validation and area identification (Bahrain: block). */
  geo_unit: z.enum(["block", "postal_code", "none"]).default("none"),
  /** Single-line format; tokens in braces. */
  line_format: z.string().max(200),
  /** Delivery addresses need a confirmed map location (pin or authorized lookup). */
  require_location_for_delivery: z.boolean().default(true),
  /** Pins outside this box are refused: [min_lat, min_lng, max_lat, max_lng]. */
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  /** Pin farther than this from the block centre (plus its radius) needs a second confirmation. */
  max_pin_distance_m: z.number().int().min(100).max(50000).default(2500),
  map_centre: z.tuple([z.number(), z.number()]),
})
export type AddressSchemaT = z.infer<typeof AddressSchema>

const L = (en: string, ar: string) => ({ en, ar })
export const DEFAULT_SCHEMAS: Record<string, AddressSchemaT> = {
  bh: AddressSchema.parse({
    country_code: "bh", name: L("Bahrain", "البحرين"), phone_country: "BH", geo_unit: "block",
    line_format: "Building {building}, Road {road}, Block {block}{, Flat |flat}{, Floor |floor}{, |area}",
    bbox: [25.55, 50.3, 26.35, 50.85], map_centre: [26.0667, 50.5577], max_pin_distance_m: 2500,
    fields: [
      { key: "recipient_name", label: L("Recipient name", "اسم المستلم"), required_for: ["delivery"], max: 120 },
      { key: "phone", label: L("Delivery contact number", "رقم التواصل للتوصيل"), required_for: ["delivery"], input: "tel", max: 30 },
      { key: "building", label: L("Building / house", "المبنى / المنزل"), required_for: ["delivery", "location"], pattern: "^[0-9]{1,5}[A-Za-z]?$", max: 10, input: "numeric" },
      { key: "road", label: L("Road", "الطريق"), required_for: ["delivery", "location"], pattern: "^[0-9]{1,5}$", max: 10, input: "numeric" },
      { key: "block", label: L("Block", "المجمع"), required_for: ["delivery", "location"], pattern: "^[0-9]{3,4}$", max: 6, input: "numeric" },
      { key: "flat", label: L("Flat / office", "الشقة / المكتب"), max: 20 },
      { key: "floor", label: L("Floor", "الطابق"), max: 10 },
      { key: "area", label: L("Area", "المنطقة"), max: 80 },
      { key: "instructions", label: L("Delivery instructions", "تعليمات التوصيل"), max: 300, input: "multiline" },
    ],
  }),
  /** Any other country: international free-form address; a map pin is optional. */
  default: AddressSchema.parse({
    country_code: "zz", name: L("Other countries", "دول أخرى"), phone_country: "BH", geo_unit: "none",
    line_format: "{address_1}{, |address_2}{, |city}{ |postal_code}", require_location_for_delivery: false,
    bbox: [-90, -180, 90, 180], map_centre: [26.0667, 50.5577],
    fields: [
      { key: "recipient_name", label: L("Recipient name", "اسم المستلم"), required_for: ["delivery"], max: 120 },
      { key: "phone", label: L("Contact number", "رقم التواصل"), required_for: ["delivery"], input: "tel", max: 30 },
      { key: "address_1", label: L("Address", "العنوان"), required_for: ["delivery", "location"], max: 200 },
      { key: "address_2", label: L("Address line 2", "سطر العنوان 2"), max: 200 },
      { key: "city", label: L("City", "المدينة"), required_for: ["delivery", "location"], max: 80 },
      { key: "province", label: L("State / province", "الولاية / المحافظة"), max: 80 },
      { key: "postal_code", label: L("Postal code", "الرمز البريدي"), max: 20 },
      { key: "instructions", label: L("Delivery instructions", "تعليمات التوصيل"), max: 300, input: "multiline" },
    ],
  }),
}

let cache: { at: number; rows: Map<string, AddressSchemaT> } | null = null
export const invalidateSchemas = () => { cache = null }

async function overrides(c: C) {
  if (cache && Date.now() - cache.at < 30_000) return cache.rows
  const rows = await c.resolve(ADDRESS_MODULE).listAddressSchemaConfigs({}, { take: 300 }).catch(() => [])
  const m = new Map<string, AddressSchemaT>()
  for (const r of rows) { const p = AddressSchema.safeParse(r.schema); if (p.success) m.set(r.country_code, p.data) }
  cache = { at: Date.now(), rows: m }
  return m
}

export async function schemaFor(c: C, country: string): Promise<AddressSchemaT> {
  const cc = String(country ?? "").toLowerCase()
  const o = await overrides(c)
  return o.get(cc) ?? DEFAULT_SCHEMAS[cc] ?? { ...DEFAULT_SCHEMAS.default, country_code: /^[a-z]{2}$/.test(cc) ? cc : "zz" }
}

export async function listSchemas(c: C) {
  const o = await overrides(c)
  const all = new Map<string, AddressSchemaT>(Object.entries(DEFAULT_SCHEMAS).filter(([k]) => k !== "default"))
  for (const [k, v] of o) all.set(k, v)
  return { schemas: [...all.values()], default: DEFAULT_SCHEMAS.default }
}

export async function setSchema(c: C, actorId: string, schema: unknown) {
  const p = AddressSchema.safeParse(schema)
  if (!p.success) throw new FouladError("invalid_input", "Invalid address schema", z.treeifyError(p.error))
  const svc = c.resolve(ADDRESS_MODULE)
  const [row] = await svc.listAddressSchemaConfigs({ country_code: p.data.country_code }, { take: 1 })
  if (row) await svc.updateAddressSchemaConfigs({ id: row.id, schema: p.data, updated_by: actorId })
  else await svc.createAddressSchemaConfigs({ country_code: p.data.country_code, schema: p.data, updated_by: actorId })
  invalidateSchemas()
  return { schema: p.data, previous: row?.schema ?? null }
}
