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
  if (!c.email && !c.phone && !c.whatsapp && !c.address && !c.opening_hours) return null
  return (
    <section class="block contact">
      {title ? <h2>{title}</h2> : null}
      <ul class="plain">
        {c.address ? <li>{tx(ctx.locale, c.address)}</li> : null}
        {c.phone ? <li><a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`}>{c.phone}</a></li> : null}
        {c.whatsapp ? <li><a href={`https://wa.me/${c.whatsapp.replace(/\D/g, "")}`} rel="noopener">WhatsApp {c.whatsapp}</a></li> : null}
        {c.email ? <li><a href={`mailto:${c.email}`}>{c.email}</a></li> : null}
        {c.opening_hours ? <li class="hours">{tx(ctx.locale, c.opening_hours)}</li> : null}
      </ul>
    </section>
  )
}

/** Responsive image: optimised library images (<sha>-o.<ext>) get WebP sizes 480/960/1600 via srcset. */
export const Pic: FC<{ src: string; alt?: string; sizes?: string; eager?: boolean; cls?: string }> = ({ src, alt, sizes, eager, cls }) => {
  // Library uploads: <sha>-o.<ext>; imported catalog photos: media/<business>/products/<name>.<png|jpg> (sizes made by Sedra).
  const m = /^(.*)-o\.(png|jpg|webp)$/.exec(src) ?? /^(https:\/\/media\.sedra\.one\/media\/[a-z0-9-]+\/products\/[A-Za-z0-9_-]+)\.(png|jpe?g)$/i.exec(src)
  return (
    <img src={m ? `${m[1]}-w960.webp` : src} alt={alt ?? ""} class={cls} loading={eager ? "eager" : "lazy"} decoding="async" {...(eager ? { fetchpriority: "high" } : {})}
      {...(m ? { srcset: [480, 960, 1600].map((w) => `${m[1]}-w${w}.webp ${w}w`).join(", "), sizes: sizes ?? "(max-width: 760px) 100vw, 1120px" } : {})} />
  )
}

const ICONS: Record<string, string> = { delivery: "🚚", pickup: "🏬", payment: "💳", quality: "✔︎", gift: "🎁", leaf: "🌿", star: "★", heart: "♥", clock: "⏱", shield: "🛡", chat: "💬", location: "📍", coffee: "☕", sparkle: "✦" }

/** CSS classes for a section's shared style options (background, alignment, spacing, width, animation). */
const cls = (s: any, base: string) => {
  const st = s.style ?? {}
  return [base, "sec", st.background && st.background !== "default" ? `bg-${st.background}` : "", st.align ? `al-${st.align}` : "", st.spacing ? `sp-${st.spacing}` : "", st.width === "full" ? "w-full" : "", st.animation && st.animation !== "none" ? `anim anim-${st.animation}` : ""].filter(Boolean).join(" ")
}
const Btn: FC<{ cta: any; l: Locale; ghost?: boolean }> = ({ cta, l, ghost }) => (cta ? <a class={`btn${ghost ? " ghost" : ""}`} href={cta.href}>{tx(l, cta.label)}</a> : null)

export const Sections: FC<{ ctx: Ctx; sections: any[]; products: Record<number, any[]>; categories?: any[] }> = ({ ctx, sections, products, categories }) => (
  <>
    {sections.map((s, i) => {
      const l = ctx.locale
      const id = s.anchor ? { id: s.anchor } : {}
      switch (s.type) {
        case "hero": {
          const layout = s.layout ?? (s.image_url ? "overlay" : "center")
          const text = (
            <div class="hero-text">
              {s.eyebrow ? <p class="eyebrow">{tx(l, s.eyebrow)}</p> : null}
              <h1>{tx(l, s.title) || ctx.tenant.name}</h1>
              {s.subtitle ? <p class="lead">{tx(l, s.subtitle)}</p> : null}
              {s.cta || s.cta_secondary ? <div class="row ctas"><Btn cta={s.cta} l={l} /><Btn cta={s.cta_secondary} l={l} ghost /></div> : null}
            </div>
          )
          if (layout === "split" && s.image_url) return <section {...id} class={cls(s, "hero hero-split")}>{text}<Pic src={s.image_url} alt={tx(l, s.image_alt)} eager sizes="(max-width: 760px) 100vw, 560px" /></section>
          return (
            <section {...id} class={cls(s, `hero${s.image_url ? " with-image" : ""}${layout === "center" ? " al-center" : ""}`)} style={s.image_url ? `--hero:url("${encodeURI(s.image_url)}")` : undefined}>
              {text}
            </section>
          )
        }
        case "announcement":
          return <div {...id} class={cls(s, "alert info")}>{tx(l, s.text)}</div>
        case "product_collection": {
          const list = products[i] ?? []
          if (!list.length) return null
          return (
            <section {...id} class={cls(s, "block")}>
              <div class="sec-head"><h2>{tx(l, s.title) || ctx.t.featured}</h2>{s.cta ? <a class="more" href={s.cta.href}>{tx(l, s.cta.label)}</a> : null}</div>
              {s.subtitle ? <p class="muted">{tx(l, s.subtitle)}</p> : null}
              <div class={s.layout === "carousel" ? "rail" : "grid"}>{list.map((p) => <ProductCard p={p} ctx={ctx} />)}</div>
            </section>
          )
        }
        case "category_grid": {
          const cats = (categories ?? []).filter((c: any) => !s.category_ids?.length || s.category_ids.includes(c.id)).slice(0, s.limit ?? 8)
          if (!cats.length) return null
          return (
            <section {...id} class={cls(s, "block")}>
              {s.title ? <h2>{tx(l, s.title)}</h2> : null}
              <div class="cats">{cats.map((c: any) => <a class="cat" href={`/products?category=${c.id}`}><span>{loc(l, c.name, c.name_ar)}</span></a>)}</div>
            </section>
          )
        }
        case "text":
          return <section {...id} class={cls(s, "block text")}>{s.title ? <h2>{tx(l, s.title)}</h2> : null}<Paras text={tx(l, s.body)} /></section>
        case "image_banner": {
          const img = <Pic src={s.image_url} alt={tx(l, s.alt)} />
          return (
            <section {...id} class={cls(s, "block banner")}>
              {s.href ? <a href={s.href}>{img}</a> : img}
              {s.title ? <div class="banner-text"><h2>{tx(l, s.title)}</h2>{s.subtitle ? <p>{tx(l, s.subtitle)}</p> : null}</div> : null}
            </section>
          )
        }
        case "gallery":
          return (
            <section {...id} class={cls(s, "block")}>
              {s.title ? <h2>{tx(l, s.title)}</h2> : null}
              <div class={`gallery g-${s.layout ?? "grid"}`}>{(s.images ?? []).map((im: any) => <Pic src={im.url} alt={tx(l, im.alt)} sizes="(max-width: 760px) 50vw, 360px" />)}</div>
            </section>
          )
        case "features":
          return (
            <section {...id} class={cls(s, "block")}>
              {s.title ? <h2>{tx(l, s.title)}</h2> : null}
              <div class="features">{(s.items ?? []).map((it: any) => <div class="feature">{it.icon ? <span class="ico" aria-hidden="true">{ICONS[it.icon] ?? "•"}</span> : null}<h3>{tx(l, it.title)}</h3>{it.text ? <p class="muted">{tx(l, it.text)}</p> : null}</div>)}</div>
            </section>
          )
        case "split":
          return (
            <section {...id} class={cls(s, `block split${s.image_side === "start" ? " img-start" : ""}`)}>
              <div class="split-text"><h2>{tx(l, s.title)}</h2>{s.text ? <Paras text={tx(l, s.text)} /> : null}<Btn cta={s.cta} l={l} /></div>
              <Pic src={s.image_url} alt={tx(l, s.image_alt)} sizes="(max-width: 760px) 100vw, 560px" />
            </section>
          )
        case "testimonials":
          return (
            <section {...id} class={cls(s, "block")}>
              {s.title ? <h2>{tx(l, s.title)}</h2> : null}
              <div class="quotes">{(s.items ?? []).map((q: any) => <figure class="quote"><blockquote>{tx(l, q.quote)}</blockquote><figcaption>{tx(l, q.author)}</figcaption></figure>)}</div>
            </section>
          )
        case "cta_band":
          return <section {...id} class={cls({ ...s, style: { background: "gradient", align: "center", ...(s.style ?? {}) } }, "block band")}><h2>{tx(l, s.title)}</h2>{s.text ? <p>{tx(l, s.text)}</p> : null}<Btn cta={s.cta} l={l} /></section>
        case "faq":
          return (
            <section {...id} class={cls(s, "block faq")}>
              <h2>{tx(l, s.title) || (l === "ar" ? "الأسئلة الشائعة" : "Frequently asked questions")}</h2>
              {(s.items ?? []).map((it: any) => <details><summary>{tx(l, it.q)}</summary><Paras text={tx(l, it.a)} /></details>)}
            </section>
          )
        case "contact":
        case "locations":
          return <div {...id} class={cls(s, "")}><Contact ctx={ctx} title={tx(l, s.title) || (l === "ar" ? "تواصل معنا" : "Contact us")} /></div>
        case "booking_cta":
          return <section {...id} class={cls(s, "block cta")}><h2>{tx(l, s.title)}</h2>{s.text ? <p>{tx(l, s.text)}</p> : null}</section>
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
