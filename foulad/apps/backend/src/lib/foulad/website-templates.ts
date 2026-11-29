import { Modules } from "@medusajs/framework/utils"
import { TENANT_MODULE } from "../../modules/tenant"
import { getSite, SiteConfig, themeOf, THEMES, type SiteConfigT } from "./website"
import { tenantCategoryIds, scopedProductIds } from "./scope"
import { listOptions } from "./capabilities/delivery"
import { offlineConfig } from "./offline-payments"
import { FouladError } from "./errors"

/**
 * Professional starting websites built from the business's REAL data: its name, logo, categories, products,
 * delivery options, pickup points and enabled payment methods. Nothing is invented: a feature appears only
 * when it is true for the business (for example "Cash on delivery" only when that method is enabled). The result
 * is an ordinary draft in the one website configuration format, editable in the Sedra app and by AI.
 */
type C = any
const fmt = (n: number, cur: string) => `${n.toFixed(cur === "bhd" || cur === "kwd" || cur === "omr" ? 3 : 2)} ${cur.toUpperCase()}`

export async function professionalDraft(c: C, tenantId: string, o: { theme_id?: string; keep_colors?: boolean; motion?: "none" | "subtle" | "expressive" } = {}): Promise<{ theme_id: string; draft: SiteConfigT; facts_used: string[] }> {
  const t = await c.resolve(TENANT_MODULE).retrieveTenant(tenantId)
  const site = await getSite(c, tenantId)
  const theme = themeOf(o.theme_id ?? site.theme_id) ?? THEMES[0]
  if (!theme) throw new FouladError("invalid_input", "Unknown theme")
  const cur = String(t.default_currency_code ?? "bhd")
  const prev: any = site.draft ?? {}
  const facts: string[] = []
  const name = prev.branding?.store_name ?? { en: t.name, ...(t.settings?.name_ar ? { ar: t.settings.name_ar } : {}) }

  const ctx = { container: c, tenantId, actor: { type: "user", id: "system", platformAdmin: false, scopes: "*", memberships: {} }, vendorId: null }
  const catIds = await tenantCategoryIds(c, tenantId)
  const cats = catIds.length ? await c.resolve(Modules.PRODUCT).listProductCategories({ id: catIds, is_active: true }, { take: 50 }) : []
  const productIds = await scopedProductIds(ctx as any)
  const options = await listOptions(ctx).catch(() => [] as any[])
  const delivery = options.filter((x: any) => x.enabled && x.kind === "delivery")
  const pickup = options.filter((x: any) => x.enabled && x.kind === "pickup")
  const pay = offlineConfig(t)

  const features: any[] = []
  if (delivery.length) {
    // Only priced options count; an option without a price never becomes a "free delivery" claim.
    const priced = delivery.map((d: any) => d.amount).filter((a: any) => typeof a === "number" && Number.isFinite(a))
    const min = priced.length ? Math.min(...priced) : null
    const text = min === null ? { en: "Delivery to your address", ar: "التوصيل إلى عنوانك" }
      : min > 0 ? { en: `Delivery from ${fmt(min, cur)}`, ar: `التوصيل ابتداءً من ${fmt(min, cur)}` }
      : priced.every((a: number) => a === 0) ? { en: "Free delivery", ar: "توصيل مجاني" } : { en: "Free delivery option available", ar: "يتوفر خيار توصيل مجاني" }
    features.push({ icon: "delivery", title: { en: "Home delivery", ar: "توصيل للمنازل" }, text })
    facts.push(`delivery options (${delivery.length})`)
  }
  if (pickup.length) {
    const p = pickup[0]
    features.push({ icon: "pickup", title: { en: "Pickup available", ar: "الاستلام متاح" }, text: { en: p.pickup?.name ?? p.name, ar: p.name_ar ?? p.pickup?.name_ar ?? "استلام من المتجر" } })
    facts.push(`pickup points (${pickup.length})`)
  }
  if (pay.cash_on_delivery?.enabled) { features.push({ icon: "payment", title: { en: "Cash on delivery", ar: "الدفع عند التوصيل" } }); facts.push("cash on delivery enabled") }
  else if (pay.bank_transfer?.enabled) { features.push({ icon: "payment", title: { en: "Bank transfer", ar: "تحويل بنكي" } }); facts.push("bank transfer enabled") }

  const sections: any[] = [{
    type: "hero",
    title: name,
    ...(prev.home?.sections?.find((s: any) => s.type === "hero")?.subtitle ? { subtitle: prev.home.sections.find((s: any) => s.type === "hero").subtitle } : prev.seo?.description ? { subtitle: prev.seo.description } : {}),
    ...(productIds.length ? { cta: { label: { en: "Shop now", ar: "تسوّق الآن" }, href: "/products" } } : {}),
    layout: "center",
    style: { background: "gradient", align: "center", spacing: "spacious", animation: "rise" },
  }]
  if (features.length) sections.push({ type: "features", items: features.slice(0, 4), style: { animation: "stagger", spacing: "normal" } })
  if (cats.length >= 2) { sections.push({ type: "category_grid", title: { en: "Shop by category", ar: "تسوّق حسب الفئة" }, limit: 8, style: { animation: "fade" } }); facts.push(`categories (${cats.length})`) }
  if (productIds.length) {
    sections.push({ type: "product_collection", title: { en: "Featured", ar: "مختارات" }, limit: 8, layout: "grid", cta: { label: { en: "View all", ar: "عرض الكل" }, href: "/products" }, style: { animation: "stagger" } })
    facts.push(`products (${productIds.length})`)
    for (const cat of cats.slice(0, 2)) sections.push({ type: "product_collection", title: { en: cat.name, ...(cat.metadata?.name_ar ? { ar: cat.metadata.name_ar } : {}) }, category_id: cat.id, limit: 8, layout: "carousel", style: { background: "surface", animation: "fade" } })
  }
  if (theme.modules.includes("reservations")) sections.push({ type: "service_list", limit: 8 }, { type: "booking_cta", title: { en: "Book an appointment", ar: "احجز موعدًا" }, style: { background: "gradient" } })
  sections.push({ type: "contact", anchor: "contact", title: { en: "Visit or contact us", ar: "زورونا أو تواصلوا معنا" }, style: { background: "surface" } })

  const colors = o.keep_colors && prev.branding?.colors ? prev.branding.colors : theme.defaults.colors
  const draft = SiteConfig.parse({
    ...prev,
    branding: {
      ...(prev.branding ?? {}),
      store_name: name, colors, radius: theme.defaults.radius, font_latin: theme.defaults.font_latin, font_arabic: theme.defaults.font_arabic,
      gradient: { from: colors.primary, to: colors.accent, angle: 135 }, button_style: theme.layout === "editorial" ? "square" : "pill",
      motion: o.motion ?? "subtle", type_scale: "comfortable", header: { style: "solid", sticky: true },
    },
    home: { sections },
    navigation: prev.navigation?.header?.length ? prev.navigation : { header: [{ label: { en: "Contact", ar: "تواصل" }, href: "/#contact" }], footer: prev.navigation?.footer ?? [] },
  })
  return { theme_id: theme.id, draft, facts_used: facts }
}
