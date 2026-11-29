/**
 * Renders the website a business publishes from the Sedra app (shared engine, every merchant): sections,
 * pages, navigation, contact, social links. All merchant text is escaped by JSX; no raw HTML, no scripts.
 */
import type { FC } from "hono/jsx"
import { loc, type Locale } from "./i18n"
import { ProductCard, type Ctx } from "./views"

export type L = { en?: string; ar?: string } | null | undefined
export const tx = (l: Locale, v: L) => (v ? (l === "ar" ? v.ar || v.en : v.en || v.ar) ?? "" : "")

const SOCIAL: Record<string, { en: string; ar: string }> = {
  instagram: { en: "Instagram", ar: "إنستغرام" }, x: { en: "X", ar: "إكس" }, facebook: { en: "Facebook", ar: "فيسبوك" },
  tiktok: { en: "TikTok", ar: "تيك توك" }, snapchat: { en: "Snapchat", ar: "سناب شات" }, youtube: { en: "YouTube", ar: "يوتيوب" },
  linkedin: { en: "LinkedIn", ar: "لينكدإن" }, whatsapp: { en: "WhatsApp", ar: "واتساب" },
}

/** Product ids/categories each product_collection section needs, so the route can fetch them up front. */
export function collectionsOf(sections: any[]) {
  return sections.map((s, i) => (s.type === "product_collection" ? { i, category_id: s.category_id, product_ids: s.product_ids, limit: s.limit ?? 12 } : null)).filter(Boolean) as { i: number; category_id?: string; product_ids?: string[]; limit: number }[]
}

const Paras: FC<{ text: string }> = ({ text }) => <>{text.split(/\n{2,}/).map((p) => <p>{p.split("\n").map((line, j) => (j ? <><br />{line}</> : line))}</p>)}</>

export const Contact: FC<{ ctx: Ctx; title?: string }> = ({ ctx, title }) => {
  const c = ctx.site?.contact ?? {}
  if (!c.email && !c.phone && !c.whatsapp && !c.address) return null
  return (
    <section class="block contact">
      {title ? <h2>{title}</h2> : null}
      <ul class="plain">
        {c.address ? <li>{tx(ctx.locale, c.address)}</li> : null}
        {c.phone ? <li><a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`}>{c.phone}</a></li> : null}
        {c.whatsapp ? <li><a href={`https://wa.me/${c.whatsapp.replace(/\D/g, "")}`} rel="noopener">WhatsApp {c.whatsapp}</a></li> : null}
        {c.email ? <li><a href={`mailto:${c.email}`}>{c.email}</a></li> : null}
      </ul>
    </section>
  )
}

export const Sections: FC<{ ctx: Ctx; sections: any[]; products: Record<number, any[]> }> = ({ ctx, sections, products }) => (
  <>
    {sections.map((s, i) => {
      const l = ctx.locale
      switch (s.type) {
        case "hero":
          return (
            <section class={`hero${s.image_url ? " with-image" : ""}`} style={s.image_url ? `--hero:url("${encodeURI(s.image_url)}")` : undefined}>
              <h1>{tx(l, s.title) || ctx.tenant.name}</h1>
              {s.subtitle ? <p>{tx(l, s.subtitle)}</p> : null}
              {s.cta ? <a class="btn" href={s.cta.href}>{tx(l, s.cta.label)}</a> : null}
            </section>
          )
        case "announcement":
          return <div class="alert info">{tx(l, s.text)}</div>
        case "product_collection": {
          const list = products[i] ?? []
          if (!list.length) return null
          return (
            <section class="block">
              <h2>{tx(l, s.title) || ctx.t.featured}</h2>
              <div class="grid">{list.map((p) => <ProductCard p={p} ctx={ctx} />)}</div>
            </section>
          )
        }
        case "text":
          return <section class="block text">{s.title ? <h2>{tx(l, s.title)}</h2> : null}<Paras text={tx(l, s.body)} /></section>
        case "image_banner": {
          const img = <img src={s.image_url} alt={tx(l, s.alt)} loading="lazy" />
          return <section class="block banner">{s.href ? <a href={s.href}>{img}</a> : img}</section>
        }
        case "faq":
          return (
            <section class="block faq">
              <h2>{tx(l, s.title) || (l === "ar" ? "الأسئلة الشائعة" : "Frequently asked questions")}</h2>
              {(s.items ?? []).map((it: any) => <details><summary>{tx(l, it.q)}</summary><Paras text={tx(l, it.a)} /></details>)}
            </section>
          )
        case "contact":
        case "locations":
          return <Contact ctx={ctx} title={tx(l, s.title) || (l === "ar" ? "تواصل معنا" : "Contact us")} />
        case "booking_cta":
          return <section class="block cta"><h2>{tx(l, s.title)}</h2>{s.text ? <p>{tx(l, s.text)}</p> : null}</section>
        default:
          return null
      }
    })}
  </>
)

export const FooterSite: FC<{ ctx: Ctx }> = ({ ctx }) => {
  const s = ctx.site
  if (!s) return null
  const l = ctx.locale
  return (
    <div class="footer-site">
      {s.navigation?.footer?.length ? <nav class="chips" aria-label="Footer">{s.navigation.footer.map((n: any) => <a href={n.href}>{tx(l, n.label)}</a>)}</nav> : null}
      {s.footer?.text ? <p class="small">{tx(l, s.footer.text)}</p> : null}
      {s.social?.length ? <nav class="chips" aria-label={l === "ar" ? "التواصل الاجتماعي" : "Social"}>{s.social.map((x: any) => <a href={x.url} rel="noopener me">{SOCIAL[x.network]?.[l] ?? x.network}</a>)}</nav> : null}
      {s.footer?.show_locations !== false ? <Contact ctx={ctx} /> : null}
    </div>
  )
}

export const localizedName = (ctx: Ctx) => tx(ctx.locale, ctx.site?.branding?.store_name) || loc(ctx.locale, ctx.tenant.name, ctx.tenant.name_ar)
