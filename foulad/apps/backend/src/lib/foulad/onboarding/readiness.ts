import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { TENANT_MODULE } from "../../../modules/tenant"
import { BOOKING_MODULE } from "../../../modules/booking"
import { WEBSITE_MODULE } from "../../../modules/website"
import { MERCHANT_PAYMENTS_MODULE } from "../../../modules/merchant-payments"
import { activeModules } from "../business-modules"
import { TenantScope } from "../scope"
import { offlineMethodsView } from "../offline-payments"
import { commercialState } from "./verification"

/**
 * Authoritative setup checklist and launch readiness, derived from the business's actual configuration (never a
 * stored percentage). Items that do not apply to this business (for example booking locations without the
 * reservations module) are marked not_applicable. next_actions lists the recommended next steps in order.
 */
type C = any
type Item = { key: string; title: { en: string; ar: string }; state: "done" | "todo" | "not_applicable" | "blocked"; required: boolean; detail: string | null; target: { screen: string; capability?: string } }

export async function readiness(c: C, tenantOrId: any) {
  const t = typeof tenantOrId === "string" ? await c.resolve(TENANT_MODULE).retrieveTenant(tenantOrId) : tenantOrId
  const mods = await activeModules(c, t.id)
  const sells = mods.has("commerce.physical")
  const books = mods.has("reservations")
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const scIds = await TenantScope.salesChannelIds(c, t.id).catch(() => [] as string[])
  const { data: links } = scIds.length ? await query.graph({ entity: "product_sales_channel", fields: ["product_id"], filters: { sales_channel_id: scIds } }).catch(() => ({ data: [] })) : { data: [] }
  const productCount = new Set((links as any[]).map((l) => l.product_id)).size
  const booking = c.resolve(BOOKING_MODULE)
  const [, serviceCount] = books ? await booking.listAndCountBookingServices({ tenant_id: t.id }, { take: 1 }).catch(() => [[], 0]) : [[], 0]
  const [, bookingLocations] = books ? await booking.listAndCountBookingLocations({ tenant_id: t.id }, { take: 1 }).catch(() => [[], 0]) : [[], 0]
  const locIds = await TenantScope.stockLocationIds(c, t.id).catch(() => [] as string[])
  const { data: locs } = locIds.length ? await query.graph({ entity: "stock_location", fields: ["id", "address.address_1", "address.city"], filters: { id: locIds } }).catch(() => ({ data: [] })) : { data: [] }
  const addressed = (locs as any[]).some((l) => l.address?.address_1?.trim())
  const [site] = await c.resolve(WEBSITE_MODULE).listWebsites({ tenant_id: t.id }, { take: 1 })
  const customized = !!site && (site.published || new Date(site.updated_at).getTime() - new Date(site.created_at).getTime() > 2000)
  const accounts = await c.resolve(MERCHANT_PAYMENTS_MODULE).listMerchantPaymentAccounts({ tenant_id: t.id, status: "enabled" }, { take: 10 }).catch(() => [])
  const offline = offlineMethodsView(t).filter((m: any) => m.offered_at_checkout)
  const commercial = await commercialState(c, t)
  const verified = ["verified", "expiring_soon"].includes(commercial.verification_status)

  const items: Item[] = [
    { key: "business_created", title: { en: "Business created", ar: "تم إنشاء النشاط التجاري" }, state: "done", required: true, detail: null, target: { screen: "business.profile" } },
    { key: "products_configured", title: { en: "Add products", ar: "أضف المنتجات" }, state: !sells ? "not_applicable" : productCount ? "done" : "todo", required: sells, detail: sells ? `${productCount} product(s)` : null, target: { screen: "catalog.products", capability: "catalog.products.create" } },
    { key: "services_configured", title: { en: "Add services", ar: "أضف الخدمات" }, state: !books ? "not_applicable" : serviceCount ? "done" : "todo", required: books, detail: books ? `${serviceCount} service(s)` : null, target: { screen: "bookings.services" } },
    { key: "website_customized", title: { en: "Customize your website", ar: "خصص موقعك" }, state: customized ? "done" : "todo", required: false, detail: null, target: { screen: "website.editor", capability: "website.update_draft" } },
    { key: "delivery_locations", title: { en: "Set your pickup and delivery location", ar: "حدد موقع الاستلام والتوصيل" }, state: !sells ? "not_applicable" : addressed ? "done" : "todo", required: sells, detail: null, target: { screen: "settings.locations" } },
    { key: "booking_locations", title: { en: "Add a booking location", ar: "أضف موقعًا للحجوزات" }, state: !books ? "not_applicable" : bookingLocations ? "done" : "todo", required: books, detail: null, target: { screen: "bookings.locations" } },
    { key: "payment_methods", title: { en: "Choose how customers pay", ar: "اختر طرق الدفع" }, state: accounts.length || offline.length ? "done" : "todo", required: true, detail: [...accounts.map((a: any) => a.provider), ...offline.map((m: any) => m.method)].join(", ") || null, target: { screen: "payments.settings", capability: "payments.offline_methods.set" } },
    { key: "business_verification", title: { en: "Verify your business", ar: "وثّق نشاطك التجاري" }, state: verified ? "done" : ["submitted", "under_review"].includes(commercial.verification_status) ? "blocked" : "todo", required: !["test_business", "enforcement_off", "existing_business_transition"].includes(commercial.reason) || verified, detail: commercial.verification_status, target: { screen: "business.verification" } },
    { key: "website_published", title: { en: "Publish your website", ar: "انشر موقعك" }, state: site?.published ? "done" : "todo", required: true, detail: null, target: { screen: "website.editor", capability: "website.publish" } },
  ]
  const requiredOpen = items.filter((i) => i.required && i.state !== "done" && i.state !== "not_applicable")
  const ready = requiredOpen.length === 0 && commercial.can_transact
  items.push({ key: "ready_to_transact", title: { en: "Ready to accept orders", ar: "جاهز لاستقبال الطلبات" }, state: ready ? "done" : "blocked", required: true, detail: ready ? null : commercial.can_transact ? "Finish the steps above." : `Sales are paused: ${commercial.reason}.`, target: { screen: "business.setup" } })
  return {
    tenant_id: t.id,
    ready_to_transact: ready,
    commercial,
    items,
    completed: items.filter((i) => i.state === "done").length,
    applicable: items.filter((i) => i.state !== "not_applicable").length,
    next_actions: requiredOpen.filter((i) => i.state === "todo").slice(0, 3).map((i) => ({ key: i.key, title: i.title, target: i.target })),
  }
}
