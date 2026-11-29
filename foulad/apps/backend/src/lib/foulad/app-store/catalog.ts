import { AppManifest, type AppManifestT, type AppCategory } from "./manifest"

/**
 * First-party integration catalog (Bahrain PoC). These entries DESCRIBE integrations Sedra already has; they do not
 * create a second way to manage them. Each one is bound to the existing mechanism (`native.binding`), the App Store
 * only reads its state, and setting it up opens the existing screen (`native.screen`) or capability.
 *
 * availability: available = built and usable; preview = built, not production-proven or awaiting provider
 * verification; planned = listed for discovery only, cannot be installed.
 */
export type NativeBinding =
  | { kind: "payment_account"; provider: string }
  | { kind: "offline_payments" }
  | { kind: "module"; module: string }
  | { kind: "ai_connections" }
  | { kind: "domains" }
  | { kind: "marketplace_participation" }
  | { kind: "included" }
  | { kind: "none" }

export type FirstPartyApp = {
  manifest: AppManifestT
  availability: "available" | "preview" | "planned"
  native: { binding: NativeBinding; screen: string | null; setup_capability?: string; notes?: { en: string; ar: string } }
}

const SEDRA = { name: "Sedra", website: "https://sedra.one", support_email: "support@sedra.one", privacy_policy_url: "https://sedra.one/privacy", terms_url: "https://sedra.one/terms", country: "BH" }
const SUPPORT = { email: "support@sedra.one", url: "https://sedra.one/support", languages: ["en", "ar"] as ("en" | "ar")[] }

type Spec = {
  slug: string; name: [string, string]; summary: [string, string]; description: string; category: AppCategory; provides: string[]
  countries?: string[]; tags?: string[]; pricing?: AppManifestT["pricing"]["model"]; external_account?: string; data?: Partial<AppManifestT["permissions"]["data"]>
  modules?: string[]; entitlements?: string[]; availability: FirstPartyApp["availability"]; binding: NativeBinding; screen: string | null; setup_capability?: string; notes?: { en: string; ar: string }
  scopes?: string[]
}

function entry(s: Spec): FirstPartyApp {
  const manifest = AppManifest.parse({
    manifest_version: 1,
    slug: s.slug,
    version: "1.0.0",
    name: { en: s.name[0], ar: s.name[1] },
    summary: { en: s.summary[0], ar: s.summary[1] },
    description: { en: s.description },
    category: s.category,
    tags: s.tags ?? [],
    developer: SEDRA,
    distribution: "public",
    delivery: "native",
    countries: s.countries ?? ["BH"],
    languages: ["en", "ar"],
    provides: s.provides,
    permissions: {
      role: "viewer",
      scopes: (s.scopes ?? []).map((scope) => ({ scope, reason: { en: "Part of Sedra; no separate permission is granted." } })),
      events: [],
      data: { customer_personal_data: "none", stores_data_outside_sedra: false, data_locations: [], ...(s.data ?? {}) },
    },
    dependencies: { modules: s.modules ?? [], apps: [], entitlements: s.entitlements ?? [], ...(s.external_account ? { external_account: { en: s.external_account } } : {}) },
    pricing: { model: s.pricing ?? "included_in_plan", billed_by: "none" },
    support: SUPPORT,
    sandbox: { supported: true },
  })
  return { manifest, availability: s.availability, native: { binding: s.binding, screen: s.screen, ...(s.setup_capability ? { setup_capability: s.setup_capability } : {}), ...(s.notes ? { notes: s.notes } : {}) } }
}

const GCC = ["BH", "SA", "AE", "KW", "QA", "OM"]

export const FIRST_PARTY_APPS: FirstPartyApp[] = [
  entry({
    slug: "tap-payments", name: ["Tap Payments", "تاب للمدفوعات"], summary: ["Accept cards, BENEFIT debit and Apple Pay through your Tap account.", "اقبل البطاقات وبنفت وApple Pay عبر حسابك في تاب."],
    description: "Connects the business's own Tap Payments account to its Sedra checkout (hosted payment page). Card data never reaches Sedra. Sandbox keys can be tested today; live payments need Tap's approval of the merchant account and the owner's live-payment approval.",
    category: "payments", provides: ["payments.accept", "payments.refund", "payments.apple_pay", "payments.benefit_debit"], countries: GCC, tags: ["cards", "apple-pay", "benefit"],
    pricing: "free_with_external_account", external_account: "A Tap Payments merchant account (Tap charges its own fees).", data: { customer_personal_data: "masked", stores_data_outside_sedra: true, data_locations: ["BH"] },
    availability: "preview", binding: { kind: "payment_account", provider: "tap" }, screen: "business.payments.gateways",
    notes: { en: "Implemented from Tap's documentation; pending verification with Tap test credentials.", ar: "منفذ وفق وثائق تاب، وينتظر التحقق ببيانات اختبار من تاب." },
  }),
  entry({
    slug: "credimax", name: ["CrediMax", "كريدي ماكس"], summary: ["Accept card payments through your CrediMax merchant account.", "اقبل مدفوعات البطاقات عبر حسابك التجاري في كريدي ماكس."],
    description: "Connects the business's CrediMax (Mastercard Payment Gateway Services) merchant account to Sedra checkout using the hosted checkout. Pending verification with CrediMax test credentials.",
    category: "payments", provides: ["payments.accept", "payments.refund"], tags: ["cards"], pricing: "free_with_external_account", external_account: "A CrediMax merchant account.",
    data: { customer_personal_data: "masked", stores_data_outside_sedra: true, data_locations: ["BH"] }, availability: "preview", binding: { kind: "payment_account", provider: "credimax" }, screen: "business.payments.gateways",
  }),
  entry({
    slug: "benefit-gateway", name: ["BENEFIT Payment Gateway", "بوابة بنفت للدفع"], summary: ["Bahrain debit card payments through your bank's BENEFIT terminal.", "مدفوعات بطاقات الخصم في البحرين عبر محطة بنفت من بنكك."],
    description: "Connects a BENEFIT Payment Gateway terminal issued by the business's acquiring bank. Credentials can be saved and verified in sandbox; checkout does not offer BENEFIT until server-to-server payment confirmation is implemented and verified.",
    category: "payments", provides: ["payments.accept", "payments.benefit_debit"], tags: ["benefit", "debit"], pricing: "free_with_external_account", external_account: "A BENEFIT merchant kit from the acquiring bank.",
    data: { customer_personal_data: "masked", stores_data_outside_sedra: true, data_locations: ["BH"] }, availability: "preview", binding: { kind: "payment_account", provider: "benefit" }, screen: "business.payments.gateways",
    notes: { en: "Not offered at checkout yet (server confirmation pending).", ar: "غير متاحة في الدفع بعد (بانتظار التأكيد من الخادم)." },
  }),
  entry({
    slug: "offline-payments", name: ["Cash and bank transfer", "النقد والتحويل البنكي"], summary: ["Cash on delivery, pickup, bank transfer and card terminal payments you record yourself.", "الدفع عند الاستلام والتحويل البنكي ومدفوعات الجهاز التي تسجلها بنفسك."],
    description: "Offline payment methods for orders and reservations, with an append-only payment ledger, confirmations and reversals. Recording money is a person's act; AI assistants can only propose it.",
    category: "payments", provides: ["payments.offline", "payments.cash_on_delivery", "payments.bank_transfer"], countries: ["*"], pricing: "included_in_plan",
    availability: "available", binding: { kind: "offline_payments" }, screen: "business.payments.offline", setup_capability: "payments.offline_methods.get",
  }),
  entry({
    slug: "ai-assistants", name: ["AI assistants (MCP)", "المساعدون الذكيون (MCP)"], summary: ["Let Claude, ChatGPT or another MCP assistant work in your business with your approval.", "دع Claude أو ChatGPT أو أي مساعد MCP يعمل في نشاطك بموافقتك."],
    description: "Connect any MCP-compatible assistant to https://mcp.sedra.one with OAuth sign-in and consent or a one-time connect code. Read-only or assistant access; money, publishing, prices and deletions become approvals.",
    category: "ai_mcp", provides: ["ai.assistant", "ai.mcp_server", "ai.reports"], countries: ["*"], tags: ["claude", "chatgpt", "mcp"], pricing: "included_in_plan", entitlements: ["features.ai_integrations"],
    availability: "available", binding: { kind: "ai_connections" }, screen: "business.ai",
  }),
  entry({
    slug: "media-library", name: ["Media library", "مكتبة الوسائط"], summary: ["Upload, import and optimise images once; reuse them everywhere.", "ارفع الصور واستوردها وحسّنها مرة واحدة واستخدمها في كل مكان."],
    description: "Image storage on Cloudflare R2 with WebP variants for every screen, alt text in English and Arabic, and cleanup of unused images.",
    category: "themes_components", provides: ["website.media", "catalog.images"], countries: ["*"], pricing: "included_in_plan",
    availability: "available", binding: { kind: "included" }, screen: "business.media",
  }),
  entry({
    slug: "bookings", name: ["Services and reservations", "الخدمات والحجوزات"], summary: ["Appointments with staff schedules, resources, deposits and policies.", "مواعيد مع جداول الموظفين والموارد والعرابين والسياسات."],
    description: "Services, staff schedules, resources, an availability engine and appointment booking with holds, deposits, cancellation and rescheduling policies.",
    category: "operations", provides: ["bookings.appointments", "bookings.availability"], countries: ["*"], pricing: "included_in_plan", modules: ["reservations"],
    availability: "available", binding: { kind: "module", module: "reservations" }, screen: "business.modules",
  }),
  entry({
    slug: "vending-machines", name: ["Vending machines", "آلات البيع"], summary: ["Sell from machines with their own stock and sales channel.", "بِع من آلات لها مخزونها وقناة بيعها."],
    description: "Device registry with signed device authentication, per-machine stock and channel, vend with capture after dispensing, telemetry and maintenance. Simulated only; not tested on hardware.",
    category: "hardware_devices", provides: ["devices.vending", "devices.telemetry"], countries: ["*"], pricing: "included_in_plan", modules: ["devices.vending"],
    availability: "preview", binding: { kind: "module", module: "devices.vending" }, screen: "business.modules",
  }),
  entry({
    slug: "address-intelligence", name: ["Bahrain address intelligence", "عناوين البحرين الذكية"], summary: ["Block, road and building addresses with map pins and shared delivery locations.", "عناوين المجمع والطريق والمبنى مع دبابيس الخريطة ومشاركة مواقع التوصيل."],
    description: "Structured Bahrain addresses (block, road, building, flat), geocoding against local data, delivery location snapshots on orders and time-limited location sharing with drivers.",
    category: "shipping_delivery", provides: ["shipping.addresses", "shipping.delivery_locations"], pricing: "included_in_plan",
    availability: "available", binding: { kind: "included" }, screen: null,
  }),
  entry({
    slug: "custom-domains", name: ["Custom domains", "النطاقات المخصصة"], summary: ["Connect your own domain to your Sedra website.", "اربط نطاقك الخاص بموقعك في سدرة."],
    description: "Connect shop.example.com to the business website with DNS verification and automatic certificates.",
    category: "themes_components", provides: ["website.custom_domain"], countries: ["*"], pricing: "included_in_plan", entitlements: ["features.custom_domains"],
    availability: "available", binding: { kind: "domains" }, screen: "business.website.domains", setup_capability: "domains.add",
  }),
  entry({
    slug: "website-themes", name: ["Website themes", "قوالب الموقع"], summary: ["Bilingual, right-to-left ready themes and sections for your website.", "قوالب وأقسام ثنائية اللغة تدعم الكتابة من اليمين لليسار."],
    description: "Sedra website templates and design tokens, edited as a draft and published with approval. Themes are data (JSON), not code.",
    category: "themes_components", provides: ["website.themes", "website.sections"], countries: ["*"], pricing: "included_in_plan", entitlements: ["features.website_publishing"],
    availability: "available", binding: { kind: "included" }, screen: "business.website",
  }),
  entry({
    slug: "sedra-marketplace", name: ["Sell on Sedra Marketplace", "البيع في سوق سدرة"], summary: ["List selected products and services in the Sedra Marketplace.", "اعرض منتجات وخدمات مختارة في سوق سدرة."],
    description: "Apply to the Sedra Marketplace (the consumer marketplace) and list selected items while keeping your own website, catalog, stock and customers.",
    category: "sales_channels", provides: ["sales_channel.marketplace"], pricing: "included_in_plan", entitlements: ["features.marketplace_participation"],
    availability: "available", binding: { kind: "marketplace_participation" }, screen: "business.marketplace",
  }),
  entry({
    slug: "google-merchant-center", name: ["Google Merchant Center", "Google Merchant Center"], summary: ["Planned: list your products on Google Shopping.", "مخطط: اعرض منتجاتك في Google Shopping."],
    description: "Planned product feed to Google Merchant Center. Not built; listed for discovery and to collect interest.",
    category: "sales_channels", provides: ["sales_channel.product_feed"], countries: ["*"], pricing: "free_with_external_account", external_account: "A Google Merchant Center account.",
    availability: "planned", binding: { kind: "none" }, screen: null,
  }),
  entry({
    slug: "whatsapp-notifications", name: ["WhatsApp notifications", "إشعارات واتساب"], summary: ["Planned: order and booking updates to customers on WhatsApp.", "مخطط: تحديثات الطلبات والحجوزات للعملاء عبر واتساب."],
    description: "Planned WhatsApp Business messages for order and booking updates. Not built; needs a WhatsApp Business provider decision and customer consent rules.",
    category: "marketing_communications", provides: ["messaging.whatsapp", "notifications.orders"], countries: GCC, pricing: "usage_based", external_account: "A WhatsApp Business account (the provider charges per message).",
    availability: "planned", binding: { kind: "none" }, screen: null,
  }),
  entry({
    slug: "accounting-sync", name: ["Accounting sync", "مزامنة المحاسبة"], summary: ["Planned: send sales, refunds and payouts to your accounting system.", "مخطط: أرسل المبيعات والمبالغ المستردة إلى نظامك المحاسبي."],
    description: "Planned connector for accounting systems used in the GCC (candidates: Zoho Books, Odoo, Xero, QuickBooks). Not built; the provider list is an owner decision.",
    category: "accounting_erp_crm", provides: ["accounting.sync_orders", "accounting.sync_payouts"], countries: GCC, pricing: "free_with_external_account",
    availability: "planned", binding: { kind: "none" }, screen: null,
  }),
]

export const firstPartyBySlug = (slug: string) => FIRST_PARTY_APPS.find((a) => a.manifest.slug === slug) ?? null
