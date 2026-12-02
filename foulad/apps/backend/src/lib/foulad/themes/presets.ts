/**
 * Sedra default theme: industry presets (pure data and functions, no I/O, so the storefront's evidence fixtures can
 * bundle this file). A preset chooses the artwork set, one accent colour, starter copy (English and Arabic) and the
 * order and layout variants of the home sections for an industry. It never invents facts: the only text it writes is
 * short, generic navigation copy ("Shop now", "Our menu"); products, categories, delivery and payment claims, contact
 * details and the business name always come from the business's own data (website-templates.ts). Fictional sample
 * content (sample products, sample reviews) is preview-only and lives in the storefront's test fixtures, never here.
 * Brand rule: Arabic copy never contains the Latin product name; the product is «سيدرا» everywhere.
 */
type Loc = { en: string; ar: string }
export const SEDRA_THEME_ID = "sedra"
export const PRESET_IDS = ["retail", "cafe", "beauty", "services", "fashion"] as const
export type PresetId = (typeof PRESET_IDS)[number]

export type SedraPreset = {
  id: PresetId
  name: Loc
  /** The artwork set (storefront art.tsx) used by the hero, product placeholders and empty states. */
  art: PresetId
  /** The one accent colour of the preset (contrast 4.5:1 or better on white and on the surface colour). */
  accent: string
  hero: { subtitle: Loc; cta: Loc }
  featured: { title: Loc; layout: "grid" | "carousel" }
  categories: { title: Loc }
  /** Section order for the home page (types the draft builder fills from real data; missing data drops the section). */
  order: string[]
}

/** The neutral base shared by every preset (shadcn zinc scale): only the accent changes between industries. */
export const SEDRA_BASE = { primary: "#18181B", background: "#FFFFFF", surface: "#F4F4F5", text: "#09090B", muted: "#52525B" } as const

export const SEDRA_PRESETS: Record<PresetId, SedraPreset> = {
  retail: {
    id: "retail", name: { en: "Retail", ar: "تجزئة" }, art: "retail", accent: "#0F766E",
    hero: { subtitle: { en: "Browse the collection and order in a few taps.", ar: "تصفّح المجموعة واطلب بنقرات قليلة." }, cta: { en: "Shop now", ar: "تسوّق الآن" } },
    featured: { title: { en: "Featured", ar: "مختارات" }, layout: "grid" },
    categories: { title: { en: "Shop by category", ar: "تسوّق حسب الفئة" } },
    order: ["hero", "features", "category_grid", "featured", "category_rail", "cta_band", "contact"],
  },
  cafe: {
    id: "cafe", name: { en: "Cafe and food", ar: "مقهى وأطعمة" }, art: "cafe", accent: "#8A4B2A",
    hero: { subtitle: { en: "Browse the menu and order your favourites.", ar: "تصفّح القائمة واطلب مشروباتك ووجباتك المفضلة." }, cta: { en: "Order now", ar: "اطلب الآن" } },
    featured: { title: { en: "Our menu", ar: "قائمتنا" }, layout: "grid" },
    categories: { title: { en: "Browse the menu", ar: "تصفّح القائمة" } },
    order: ["hero", "featured", "category_grid", "features", "contact"],
  },
  beauty: {
    id: "beauty", name: { en: "Beauty and salon", ar: "جمال وصالونات" }, art: "beauty", accent: "#A1405F",
    hero: { subtitle: { en: "Care and beauty, made simple.", ar: "العناية والجمال بكل بساطة." }, cta: { en: "Shop care", ar: "تسوّق العناية" } },
    featured: { title: { en: "Featured care", ar: "مختارات العناية" }, layout: "grid" },
    categories: { title: { en: "Shop by category", ar: "تسوّق حسب الفئة" } },
    order: ["hero", "service_list", "booking_cta", "category_grid", "featured", "features", "contact"],
  },
  services: {
    id: "services", name: { en: "Services", ar: "خدمات" }, art: "services", accent: "#1E4E8C",
    hero: { subtitle: { en: "Choose a service and book your time.", ar: "اختر خدمتك واحجز موعدك." }, cta: { en: "Book now", ar: "احجز الآن" } },
    featured: { title: { en: "Products", ar: "منتجات" }, layout: "grid" },
    categories: { title: { en: "Browse", ar: "تصفّح" } },
    order: ["hero", "service_list", "booking_cta", "featured", "features", "contact"],
  },
  fashion: {
    id: "fashion", name: { en: "Fashion", ar: "أزياء" }, art: "fashion", accent: "#44403C",
    hero: { subtitle: { en: "The latest pieces, ready to order.", ar: "أحدث القطع جاهزة للطلب." }, cta: { en: "Shop the collection", ar: "تسوّق المجموعة" } },
    featured: { title: { en: "New in", ar: "وصل حديثًا" }, layout: "grid" },
    categories: { title: { en: "Shop by category", ar: "تسوّق حسب الفئة" } },
    order: ["hero", "category_grid", "featured", "category_rail", "features", "contact"],
  },
}

/** Which preset an onboarding industry (business-modules.ts INDUSTRIES) uses; anything unknown or unset is retail. */
export const PRESET_OF_INDUSTRY: Record<string, PresetId> = {
  electronics: "retail", bookstore: "retail", grocery: "retail", home_garden: "retail", arts_crafts: "retail", general_retail: "retail",
  restaurant: "cafe", cafe: "cafe",
  beauty_salon: "beauty", barber: "beauty", spa_wellness: "beauty",
  fashion: "fashion",
  fitness: "services", personal_training: "services", consulting: "services", clinic: "services", education: "services", services_other: "services",
}
export const presetOf = (industry?: string | null): SedraPreset => SEDRA_PRESETS[(industry && PRESET_OF_INDUSTRY[industry]) || "retail"]

/** The facts a draft is built from (all real: see website-templates.ts). Mirrors StarterFacts in starter.ts. */
export type SedraFacts = {
  name: Partial<Loc>
  subtitle?: Partial<Loc>
  productCount: number
  categories: { id: string; name: Partial<Loc> }[]
  images?: { url: string; alt: Partial<Loc> }[]
  /** True statements only (delivery options, pickup points, enabled payment methods). */
  features: any[]
  reservations: boolean
  /** The business has a phone, WhatsApp or email (a contact band is only offered then). */
  reachable?: boolean
}

/** The design tokens a preset sets on the branding (the neutral base, the preset accent, radius, type, motion, artwork). */
export function sedraBranding(p: SedraPreset) {
  return {
    colors: { ...SEDRA_BASE, accent: p.accent },
    radius: "12px", font_latin: "Inter", font_arabic: "IBM Plex Sans Arabic", heading_font: "Inter",
    button_style: "rounded" as const, type_scale: "comfortable" as const, motion: "subtle" as const,
    header: { style: "light" as const, sticky: true }, spacing: "comfortable" as const, art: p.art,
  }
}

/** The home sections of a preset, filled from real facts. Sections whose data does not exist are left out. */
export function sedraSections(p: SedraPreset, f: SedraFacts): any[] {
  const out: any[] = []
  const shop = { href: "/products" }
  for (const kind of p.order) {
    if (kind === "hero") {
      out.push({
        type: "hero", title: f.name, subtitle: f.subtitle && (f.subtitle.en || f.subtitle.ar) ? f.subtitle : p.hero.subtitle,
        cta: p.id === "services" && f.reservations ? { label: p.hero.cta, href: "/#book" } : f.productCount ? { label: p.hero.cta, ...shop } : { label: { en: "Contact us", ar: "تواصل معنا" }, href: "/#contact" },
      })
    } else if (kind === "features") {
      if (f.features.length) out.push({ type: "features", items: f.features.slice(0, 4) })
    } else if (kind === "category_grid") {
      if (f.categories.length >= 2) out.push({ type: "category_grid", title: p.categories.title, limit: 8 })
    } else if (kind === "featured") {
      if (f.productCount) out.push({ type: "product_collection", title: p.featured.title, limit: 8, layout: p.featured.layout, cta: { label: { en: "View all", ar: "عرض الكل" }, ...shop } })
    } else if (kind === "category_rail") {
      const c = f.categories[0]
      if (f.productCount && c) out.push({ type: "product_collection", title: c.name, category_id: c.id, limit: 8, layout: "carousel", cta: { label: { en: "View all", ar: "عرض الكل" }, href: `/products?category=${encodeURIComponent(c.id)}` } })
    } else if (kind === "service_list") {
      if (f.reservations) out.push({ type: "service_list", limit: 8 })
    } else if (kind === "booking_cta") {
      if (f.reservations) out.push({ type: "booking_cta", anchor: "book", title: { en: "Book an appointment", ar: "احجز موعدًا" } })
    } else if (kind === "cta_band") {
      if (f.reachable) out.push({ type: "cta_band", title: { en: "Questions before you order?", ar: "لديك سؤال قبل الطلب؟" }, text: { en: "Message us and we will help.", ar: "راسلنا وسنساعدك." }, cta: { label: { en: "Contact us", ar: "تواصل معنا" }, href: "/#contact" } })
    } else if (kind === "contact") {
      out.push({ type: "contact", anchor: "contact", title: { en: "Visit or contact us", ar: "زورونا أو تواصلوا معنا" } })
    }
  }
  return out
}
