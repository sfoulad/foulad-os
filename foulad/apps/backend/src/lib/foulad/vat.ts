import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { FouladError } from "./errors"
import { TENANT_MODULE } from "../../modules/tenant"

/**
 * VAT registration (owner directive 2026-12-01): VAT is charged only for businesses that have recorded a VAT
 * registration, never by default. The status lives in the business's tenant settings:
 *
 *   settings.vat = { registered: boolean, number: string | null, updated_at, updated_by }
 *
 * Absent, malformed or anything but `registered === true` means NOT registered: no migration or default turns it on.
 * The Sedra tax provider (modules/tax-sedra, tp_sedra_vat) applies the Bahrain rate only to the lines of registered
 * businesses: each item follows the business that owns its product, shipping follows the storefront's business.
 */
export type VatRegistration = { registered: boolean; number: string | null }

/** Bahrain VAT account number (NBR): 15 digits. Spaces and hyphens are ignored on input. */
export const VAT_NUMBER_RE = /^\d{15}$/

const settingsOf = (t: any) => {
  const s = typeof t?.settings === "string" ? safeJson(t.settings) : t?.settings
  return s && typeof s === "object" ? s : {}
}
function safeJson(s: string) {
  try {
    return JSON.parse(s)
  } catch {
    return null
  }
}

/** A business's VAT registration, from the tenant record (or its settings). Default: not registered. */
export function vatRegistrationOf(t: any): VatRegistration {
  const v = settingsOf(t).vat
  const registered = !!v && typeof v === "object" && v.registered === true
  const number = v && typeof v === "object" && typeof v.number === "string" && v.number ? v.number : null
  return { registered, number }
}

/** Normalizes a VAT number (removes spaces and hyphens); null when empty. Throws invalid_input when malformed. */
export function normalizeVatNumber(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null
  if (typeof raw !== "string") throw new FouladError("invalid_input", "The VAT number must be text", { field: "number" })
  const n = raw.replace(/[\s-]/g, "")
  if (!n) return null
  if (!VAT_NUMBER_RE.test(n)) {
    throw new FouladError("invalid_input", "The VAT number must have 15 digits", { field: "number", reason: "invalid_vat_number" }, {
      en: "Enter the 15-digit VAT account number from your NBR registration.",
      ar: "أدخل رقم حساب ضريبة القيمة المضافة المكوّن من 15 رقمًا من تسجيلك لدى الجهاز الوطني للإيرادات.",
    })
  }
  return n
}

/**
 * Records a business's VAT registration. Only settings.vat changes. Registered businesses are charged VAT on carts
 * calculated from now on; orders already placed keep the tax they were placed with.
 */
export async function setVatRegistration(c: any, tenantId: string, input: { registered: boolean; number?: string | null }, actorId: string) {
  const number = normalizeVatNumber(input.number)
  // A registered seller's invoices must show its VAT account number, so registering needs one.
  if (input.registered === true && !number) {
    throw new FouladError("invalid_input", "A VAT-registered business needs its VAT number", { field: "number", reason: "vat_number_required" }, {
      en: "Enter the 15-digit VAT account number from your NBR registration.",
      ar: "أدخل رقم حساب ضريبة القيمة المضافة المكوّن من 15 رقمًا من تسجيلك لدى الجهاز الوطني للإيرادات.",
    })
  }
  const t = await c.resolve(TENANT_MODULE).retrieveTenant(tenantId)
  const vat = { registered: input.registered === true, number, updated_at: new Date().toISOString(), updated_by: actorId }
  // Only settings.vat is written, in one statement: a concurrent writer of other settings keys can't revert it, and
  // this write can't revert theirs.
  const { rows } = await c.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(
    `update foulad_tenant
        set settings = jsonb_set(case when jsonb_typeof(settings) = 'object' then settings else '{}'::jsonb end, '{vat}', ?::jsonb, true),
            updated_at = now()
      where id = ? and deleted_at is null
  returning id`,
    [JSON.stringify(vat), t.id]
  )
  if (!rows?.length) throw new FouladError("not_found", "Business not found")
  return { previous: vatRegistrationOf(t), vat: vatRegistrationOf({ settings: { vat } }) }
}

/**
 * Whether a business's own lines are charged VAT now: by its registration when the Bahrain tax region uses the Sedra
 * VAT provider, and always (as before) while the region is still on tp_system. Errors fall back to the registration.
 */
export async function chargesVat(c: any, t: any, providerId = "tp_sedra_vat"): Promise<boolean> {
  const registered = vatRegistrationOf(t).registered
  try {
    const [r] = await c.resolve(Modules.TAX).listTaxRegions({ country_code: "bh", parent_id: null }, { take: 1, select: ["id", "provider_id"] })
    if (!r) return false
    return r.provider_id === providerId ? registered : true
  } catch {
    return registered
  }
}

/** What the audit log keeps of a VAT registration change: never the number itself. */
export const vatAuditOf = (v: { registered: boolean; number?: string | null }) => ({ registered: v.registered === true, number_set: !!v.number })

/* ---------------- Tax line decision (pure, unit-tested) ---------------- */

type Rate = { id?: string; rate?: number | null; name: string; code?: string | null }
export type ItemLine = { line_item: { id: string; product_id?: string | null }; rates: Rate[] }
export type ShippingLine = { shipping_line: { id: string }; rates: Rate[] }

/**
 * Tax lines for the lines whose business is VAT registered, as Medusa's system provider computes them (one line per
 * applicable rate). Lines of unregistered or unknown businesses get none: Sedra never invents VAT.
 */
export function vatTaxLines(
  itemLines: ItemLine[],
  shippingLines: ShippingLine[],
  registered: { products: Set<string>; shipping: Set<string> },
  providerId: string
) {
  const lines: any[] = []
  for (const l of itemLines) {
    const pid = l.line_item?.product_id
    if (!pid || !registered.products.has(pid)) continue
    for (const r of l.rates ?? []) lines.push({ rate_id: r.id, rate: r.rate || 0, name: r.name, code: r.code, line_item_id: l.line_item.id, provider_id: providerId })
  }
  for (const l of shippingLines) {
    if (!registered.shipping.has(l.shipping_line?.id)) continue
    for (const r of l.rates ?? []) lines.push({ rate_id: r.id, rate: r.rate || 0, name: r.name, code: r.code, shipping_line_id: l.shipping_line.id, provider_id: providerId })
  }
  return lines
}

const placeholders = (n: number) => new Array(n).fill("?").join(", ")

/**
 * Which of these products and shipping methods belong to a VAT-registered business. Products: the business that
 * owns the product (tenant-product link), so a marketplace cart is decided per line. Shipping: the business whose
 * storefront (sales channel) the cart or order belongs to.
 */
export async function registeredLines(pg: any, productIds: string[], shippingIds: string[]) {
  const products = new Set<string>()
  const shipping = new Set<string>()
  const pids = [...new Set(productIds.filter(Boolean))]
  const sids = [...new Set(shippingIds.filter(Boolean))]
  if (pids.length) {
    const { rows } = await pg.raw(
      `select l.product_id as id, t.settings
         from foulad_tenant_foulad_tenant_product_product l
         join foulad_tenant t on t.id = l.foulad_tenant_id and t.deleted_at is null
        where l.deleted_at is null and l.product_id in (${placeholders(pids.length)})`,
      pids
    )
    for (const r of rows as any[]) if (vatRegistrationOf(r).registered) products.add(r.id)
  }
  if (sids.length) {
    const { rows } = await pg.raw(
      `with sm as (
         select csm.id as id, ca.sales_channel_id as sc
           from cart_shipping_method csm join cart ca on ca.id = csm.cart_id
          where csm.id in (${placeholders(sids.length)})
         union all
         select os.shipping_method_id as id, o.sales_channel_id as sc
           from order_shipping os join "order" o on o.id = os.order_id
          where os.deleted_at is null and os.shipping_method_id in (${placeholders(sids.length)})
       )
       select sm.id, t.settings
         from sm
         join foulad_tenant_foulad_tenant_sales_channel_sales_channel l on l.sales_channel_id = sm.sc and l.deleted_at is null
         join foulad_tenant t on t.id = l.foulad_tenant_id and t.deleted_at is null`,
      [...sids, ...sids]
    )
    for (const r of rows as any[]) if (vatRegistrationOf(r).registered) shipping.add(r.id)
  }
  return { products, shipping }
}
