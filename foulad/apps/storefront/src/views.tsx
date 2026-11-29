import type { Child, FC } from "hono/jsx"
import { raw } from "hono/html"
import { money, loc, fmt, type Dict, type Locale } from "./i18n"
import { FooterSite, Pic, localizedName, tx } from "./site"

export type Ctx = { tenant: any; locale: Locale; t: Dict; path: string; cartCount: number; loggedIn: boolean; origin: string; site?: any; preview?: boolean }

const FONTS: Record<string, string> = {
  Inter: "Inter:wght@400;600;700",
  "IBM Plex Sans Arabic": "IBM+Plex+Sans+Arabic:wght@400;600;700",
  Lora: "Lora:wght@400;600;700",
  Amiri: "Amiri:wght@400;700",
  Figtree: "Figtree:wght@400;600;700",
  Tajawal: "Tajawal:wght@400;500;700",
  Cairo: "Cairo:wght@400;600;700",
  "Noto Kufi Arabic": "Noto+Kufi+Arabic:wght@400;600;700",
  "DM Sans": "DM+Sans:wght@400;500;700",
  "Playfair Display": "Playfair+Display:wght@500;600;700",
  "Cormorant Garamond": "Cormorant+Garamond:wght@500;600;700",
  Montserrat: "Montserrat:wght@400;600;700",
  "Readex Pro": "Readex+Pro:wght@400;600;700",
  "Noto Naskh Arabic": "Noto+Naskh+Arabic:wght@400;600;700",
}
const SERIF = /Lora|Amiri|Playfair|Cormorant|Naskh/

/** Theme tokens come from the tenant record; dark mode is derived, not stored. */
function themeCss(theme: any) {
  const c = { primary: "#111827", accent: "#2563eb", background: "#ffffff", surface: "#f9fafb", text: "#111827", muted: "#6b7280", ...(theme?.colors ?? {}) }
  const latin = theme?.font_latin ?? "Inter"
  const arabic = theme?.font_arabic ?? "IBM Plex Sans Arabic"
  const serif = SERIF.test(latin + arabic)
  const head = theme?.heading_font ?? latin
  const g = theme?.gradient ?? { from: c.primary, to: c.accent, angle: 135 }
  const btn = theme?.button_style === "pill" ? "999px" : theme?.button_style === "square" ? "0px" : "var(--radius)"
  const scale = theme?.type_scale === "large" ? 1.12 : theme?.type_scale === "compact" ? 0.94 : 1
  return `:root{--primary:${c.primary};--accent:${c.accent};--bg:${c.background};--surface:${c.surface};--text:${c.text};--muted:${c.muted};--line:color-mix(in srgb,var(--text) 12%,transparent);--radius:${theme?.radius ?? "8px"};--font:"${latin}","${arabic}",${serif ? "Georgia,serif" : "system-ui,sans-serif"};--head:"${head}","${arabic}",${SERIF.test(head) ? "Georgia,serif" : "system-ui,sans-serif"};--grad:linear-gradient(${g.angle ?? 135}deg,${g.from},${g.to});--btn-radius:${btn};--scale:${scale};--on-primary:#fff}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:color-mix(in srgb,${c.primary} 22%,#0a0a0a);--surface:color-mix(in srgb,${c.primary} 30%,#141414);--text:#ece8e1;--muted:#a8a29a}}
:root[data-theme=dark]{--bg:color-mix(in srgb,${c.primary} 22%,#0a0a0a);--surface:color-mix(in srgb,${c.primary} 30%,#141414);--text:#ece8e1;--muted:#a8a29a}`
}

const BASE_CSS = `*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.6 var(--font)}
a{color:inherit}img{max-width:100%;display:block}.wrap{max-width:1120px;margin:0 auto;padding:0 16px}
.bar{background:var(--accent);color:#111;text-align:center;font-size:13px;padding:6px 16px}
header.site{background:var(--primary);color:var(--on-primary)}header.site .wrap{display:flex;align-items:center;gap:16px;min-height:64px;flex-wrap:wrap}
.logo{font-weight:700;font-size:22px;letter-spacing:.06em;text-decoration:none}.grow{flex:1}
.nav a{text-decoration:none;margin-inline-start:16px;font-size:15px}.nav a:hover{text-decoration:underline}
form.search{display:flex;gap:8px;flex:1;min-width:200px;max-width:420px}
input,select,button,textarea{font:inherit}input,select{width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:var(--radius);background:var(--bg);color:var(--text)}
header input{border-color:transparent}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:10px 18px;border:0;border-radius:var(--radius);background:var(--primary);color:var(--on-primary);font-weight:600;cursor:pointer;text-decoration:none;white-space:nowrap}
.btn.accent{background:var(--accent);color:#111}.btn.ghost{background:transparent;color:var(--text);border:1px solid var(--line)}.btn:disabled{opacity:.5;cursor:not-allowed}
.hero{padding:48px 0 32px}.hero h1{font-size:clamp(28px,5vw,44px);line-height:1.2;margin:0 0 8px}.hero p{color:var(--muted);font-size:18px;margin:0}
.chips{display:flex;gap:8px;flex-wrap:wrap;margin:24px 0}.chip{padding:6px 14px;border:1px solid var(--line);border-radius:999px;text-decoration:none;font-size:14px}.chip.on{background:var(--primary);color:var(--on-primary);border-color:var(--primary)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:20px;margin:16px 0 48px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);overflow:hidden;text-decoration:none;display:flex;flex-direction:column}
.card .img{aspect-ratio:1;background:var(--bg)}.card .img img{width:100%;height:100%;object-fit:cover}.card .body{padding:12px 14px 16px}
.card h3{font-size:16px;margin:0 0 4px;line-height:1.35}.price{font-weight:700;font-variant-numeric:tabular-nums}.muted{color:var(--muted)}.small{font-size:13px}
.pdp{display:grid;grid-template-columns:1fr 1fr;gap:32px;padding:32px 0 48px}.pdp .img{background:var(--surface);border-radius:var(--radius);overflow:hidden;aspect-ratio:1}
.pdp h1{margin:0 0 8px;font-size:clamp(24px,4vw,34px);line-height:1.25}.pdp .price{font-size:24px;margin:8px 0 16px}
.row{display:flex;gap:12px;align-items:center;flex-wrap:wrap}.qty{width:84px}
.panel{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:20px;margin:16px 0}
table.lines{width:100%;border-collapse:collapse}table.lines td{padding:12px 6px;border-bottom:1px solid var(--line);vertical-align:middle}
table.lines img{width:56px;height:56px;object-fit:cover;border-radius:6px}.totals div{display:flex;justify-content:space-between;padding:4px 0}.totals .grand{font-weight:700;font-size:18px;border-top:1px solid var(--line);padding-top:10px;margin-top:6px}
.two{display:grid;grid-template-columns:2fr 1fr;gap:24px;margin:24px 0 48px}.form-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.form-grid .full{grid-column:1/-1}
label{display:block;font-size:14px;font-weight:600;margin-bottom:4px}.opt{display:flex;gap:10px;align-items:center;padding:12px;border:1px solid var(--line);border-radius:var(--radius);margin:8px 0}.opt input{width:auto}
.alert{padding:12px 16px;border-radius:var(--radius);margin:16px 0;background:color-mix(in srgb,#d92d20 12%,transparent);border:1px solid color-mix(in srgb,#d92d20 40%,transparent)}.ok{background:color-mix(in srgb,#12b76a 12%,transparent);border-color:color-mix(in srgb,#12b76a 40%,transparent)}
footer.site{border-top:1px solid var(--line);padding:24px 0 40px;color:var(--muted);font-size:14px}
.layout-editorial .hero{text-align:center;padding:64px 0 40px}.layout-editorial .grid{grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:28px}.layout-editorial .card{border:0;background:transparent}.layout-editorial .card .img{border-radius:var(--radius)}.layout-editorial .card .body{padding:12px 4px;text-align:center}.layout-editorial .chips{justify-content:center}
@media (max-width:760px){.pdp,.two{grid-template-columns:1fr}.form-grid{grid-template-columns:1fr}.nav a{margin-inline-start:10px}.grid{grid-template-columns:repeat(2,1fr);gap:12px}.hero{padding:28px 0 16px}}
.hero.with-image{background:linear-gradient(rgba(0,0,0,.45),rgba(0,0,0,.45)),var(--hero) center/cover;color:#fff;border-radius:var(--radius);padding:72px 24px}.hero.with-image p{color:#f1f1f1}
.block{margin:32px 0}.block.text p{max-width:72ch}.banner img{width:100%;height:auto;border-radius:var(--radius);display:block}
.faq details{border-bottom:1px solid var(--line);padding:12px 0}.faq summary{cursor:pointer;font-weight:600}
.plain{list-style:none;padding:0;margin:0}.plain li{padding:2px 0}.footer-site{display:grid;gap:10px;margin-bottom:16px}.bar.preview{background:#7a5b00;color:#fff}
.logo img{display:block;max-height:36px;width:auto}.alert.info{background:var(--surface)}
.variants{display:flex;flex-wrap:wrap;gap:8px;border:0;padding:0;margin:12px 0}.variants label{border:1px solid var(--line);border-radius:var(--radius);padding:8px 12px;cursor:pointer}.variants input{margin-inline-end:6px}
.thumbs{display:flex;gap:8px;margin-top:8px;flex-wrap:wrap}.thumbs img{width:72px;height:72px;object-fit:cover;border-radius:6px}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
body{font-size:calc(16px*var(--scale))}h1,h2,h3{font-family:var(--head);letter-spacing:-.01em}.btn{border-radius:var(--btn-radius);transition:transform .2s ease,box-shadow .2s ease,background .2s}.btn:hover{transform:translateY(-1px);box-shadow:0 6px 18px color-mix(in srgb,var(--primary) 25%,transparent)}
.sec{position:relative}.sec.sp-compact{margin:16px 0}.sec.sp-spacious{margin:64px 0}.sec.al-center{text-align:center}.sec.al-center .row,.sec.al-center .sec-head{justify-content:center}
.sec.bg-surface,.sec.bg-primary,.sec.bg-accent,.sec.bg-gradient,.sec.bg-dark{padding:40px 24px;border-radius:var(--radius)}.sec.bg-surface{background:var(--surface)}.sec.bg-primary{background:var(--primary);color:var(--on-primary)}.sec.bg-accent{background:var(--accent);color:#111}.sec.bg-gradient{background:var(--grad);color:#fff}.sec.bg-dark{background:#0d0d0f;color:#f4f1ea}
.sec.bg-primary .muted,.sec.bg-gradient .muted,.sec.bg-dark .muted,.sec.bg-gradient p,.hero.bg-gradient .lead{color:color-mix(in srgb,currentColor 82%,transparent)}.sec.bg-gradient .btn,.sec.bg-primary .btn{background:#fff;color:#111}.sec.bg-gradient .btn.ghost{background:transparent;color:#fff;border-color:rgba(255,255,255,.6)}
.sec.w-full{margin-inline:calc(50% - 50vw);border-radius:0;padding-inline:max(16px,calc(50vw - 560px))}
.hero .eyebrow{text-transform:uppercase;letter-spacing:.14em;font-size:13px;font-weight:600;margin:0 0 10px;color:var(--accent)}.hero .lead{font-size:clamp(16px,2.2vw,20px);max-width:60ch}.hero.al-center .lead{margin-inline:auto}.hero .ctas{margin-top:20px}
.hero.bg-gradient{padding:clamp(48px,9vw,112px) 24px}.hero.bg-gradient h1{font-size:clamp(32px,6vw,58px)}
.hero-split{display:grid;grid-template-columns:1.1fr 1fr;gap:32px;align-items:center}.hero-split img{width:100%;border-radius:var(--radius);aspect-ratio:4/3;object-fit:cover}
.sec-head{display:flex;align-items:baseline;justify-content:space-between;gap:16px}.sec-head .more{font-weight:600;text-decoration:none;color:var(--primary)}
.rail{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(220px,260px);gap:16px;overflow-x:auto;scroll-snap-type:x mandatory;padding:8px 2px 20px;margin:16px 0 32px}.rail>*{scroll-snap-align:start}
.cats{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:14px;margin:16px 0}.cat{display:flex;align-items:flex-end;min-height:110px;padding:16px;border-radius:var(--radius);background:var(--grad);color:#fff;text-decoration:none;font-weight:700;font-size:17px;transition:transform .25s ease}.cat:hover{transform:translateY(-3px)}
.features{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:20px;margin:16px 0}.feature{padding:20px;border:1px solid var(--line);border-radius:var(--radius);background:var(--surface)}.feature .ico{font-size:26px;display:block;margin-bottom:8px}.feature h3{margin:0 0 4px;font-size:17px}.feature p{margin:0}
.split{display:grid;grid-template-columns:1fr 1fr;gap:40px;align-items:center}.split.img-start img{order:-1}.split img{width:100%;border-radius:var(--radius);aspect-ratio:4/3;object-fit:cover}
.gallery{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));margin:16px 0}.gallery img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:var(--radius)}.g-masonry{display:block;columns:3 220px;column-gap:12px}.g-masonry img{aspect-ratio:auto;margin-bottom:12px}.g-carousel{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(260px,80%);overflow-x:auto;scroll-snap-type:x mandatory}.g-carousel img{scroll-snap-align:center}
.quotes{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px;margin:16px 0}.quote{margin:0;padding:22px;border-radius:var(--radius);background:var(--surface);border:1px solid var(--line)}.quote blockquote{margin:0 0 10px;font-size:17px}.quote figcaption{color:var(--muted);font-weight:600}
.band{text-align:center}.band h2{font-size:clamp(24px,4vw,36px);margin:0 0 8px}.banner{position:relative}.banner-text{padding:16px 0}
header.site.hdr-light{background:var(--bg);color:var(--text);border-bottom:1px solid var(--line)}header.site.hdr-transparent{background:transparent;color:var(--text)}header.site.sticky{position:sticky;top:0;z-index:10;backdrop-filter:saturate(1.6) blur(12px);background:color-mix(in srgb,var(--primary) 92%,transparent)}header.site.hdr-light.sticky{background:color-mix(in srgb,var(--bg) 88%,transparent)}
.card{transition:transform .25s ease,box-shadow .25s ease}.card:hover{transform:translateY(-3px);box-shadow:0 12px 28px rgba(0,0,0,.08)}.card .img img{transition:transform .5s ease}.card:hover .img img{transform:scale(1.04)}
@media (max-width:760px){.hero-split,.split{grid-template-columns:1fr}.split.img-start img{order:0}.sec.bg-surface,.sec.bg-primary,.sec.bg-accent,.sec.bg-gradient,.sec.bg-dark{padding:28px 16px}}
@keyframes sd-fade{from{opacity:0}to{opacity:1}}@keyframes sd-rise{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:none}}@keyframes sd-zoom{from{opacity:0;transform:scale(.96)}to{opacity:1;transform:none}}@keyframes sd-slide{from{opacity:0;transform:translateX(-28px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:no-preference){body:not(.motion-none) .anim-fade{animation:sd-fade .8s ease both}body:not(.motion-none) .anim-rise{animation:sd-rise .8s cubic-bezier(.2,.7,.2,1) both}body:not(.motion-none) .anim-zoom{animation:sd-zoom .8s ease both}body:not(.motion-none) .anim-slide{animation:sd-slide .8s ease both}
body:not(.motion-none) .anim-stagger>*>*{animation:sd-rise .7s cubic-bezier(.2,.7,.2,1) both}body:not(.motion-none) .anim-stagger>*>*:nth-child(2){animation-delay:.08s}body:not(.motion-none) .anim-stagger>*>*:nth-child(3){animation-delay:.16s}body:not(.motion-none) .anim-stagger>*>*:nth-child(4){animation-delay:.24s}body:not(.motion-none) .anim-stagger>*>*:nth-child(n+5){animation-delay:.3s}
body.motion-expressive .anim{animation-duration:1.1s!important}
@supports (animation-timeline:view()){body:not(.motion-none) .anim:not(.hero){animation-timeline:view();animation-range:entry 0% cover 28%}body:not(.motion-none) .anim-stagger>*>*{animation-timeline:view();animation-range:entry 0% cover 25%}}}`

export const Layout: FC<{ ctx: Ctx; title: string; description?: string; jsonLd?: object; children?: Child; canonical?: string }> = ({ ctx, title, description, jsonLd, children, canonical }) => {
  const tn = ctx.tenant
  // Design tokens come from the website configuration being shown (published, or the draft in a preview).
  const b = ctx.site?.branding
  const theme = b ? { ...(tn.theme ?? {}), colors: b.colors, radius: b.radius, font_latin: b.font_latin, font_arabic: b.font_arabic, heading_font: b.heading_font, gradient: b.gradient, button_style: b.button_style, type_scale: b.type_scale, motion: b.motion, header: b.header } : tn.theme ?? {}
  const fonts = [...new Set([theme.font_latin ?? "Inter", theme.font_arabic ?? "IBM Plex Sans Arabic", theme.heading_font].filter(Boolean))].map((f) => FONTS[f as string]).filter(Boolean)
  const other: Locale = ctx.locale === "ar" ? "en" : "ar"
  const site = ctx.site
  const logo = site ? localizedName(ctx) : theme.logo_text?.[ctx.locale] ?? tn.name
  const logoUrl = site?.branding?.logo_url ?? null
  const announce = site ? tx(ctx.locale, site.announcement) : tn.content?.announcement?.[ctx.locale]
  const ogImage = site?.seo?.image_url ?? null
  return (
    <>
    {raw("<!doctype html>")}
    <html lang={ctx.locale} dir={ctx.locale === "ar" ? "rtl" : "ltr"}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title}</title>
        {description ? <meta name="description" content={description} /> : null}
        <meta property="og:title" content={title} />
        <meta property="og:site_name" content={tn.name} />
        {description ? <meta property="og:description" content={description} /> : null}
        <link rel="canonical" href={canonical ?? ctx.origin + ctx.path} />
        <link rel="alternate" hreflang="en" href={`${ctx.origin}${ctx.path}${ctx.path.includes("?") ? "&" : "?"}lang=en`} />
        <link rel="alternate" hreflang="ar" href={`${ctx.origin}${ctx.path}${ctx.path.includes("?") ? "&" : "?"}lang=ar`} />
        {ogImage ? <meta property="og:image" content={ogImage} /> : null}
        {site?.branding?.favicon_url ? <link rel="icon" href={site.branding.favicon_url} /> : null}
        {ctx.preview ? <meta name="robots" content="noindex" /> : null}
        <meta name="theme-color" content={theme.colors?.primary ?? "#111827"} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
        {fonts.length ? <link rel="stylesheet" href={`https://fonts.googleapis.com/css2?${fonts.map((f) => `family=${f}`).join("&")}&display=swap`} /> : null}
        <style>{raw(themeCss(theme) + BASE_CSS)}</style>
        {jsonLd ? <script type="application/ld+json">{raw(JSON.stringify(jsonLd).replace(/</g, "\\u003c"))}</script> : null}
      </head>
      <body class={`layout-${theme.layout ?? "grid"} motion-${theme.motion ?? "subtle"}`}>
        <a class="sr" href="#main">Skip to content</a>
        {ctx.preview ? <div class="bar preview">{ctx.locale === "ar" ? "معاينة: هذه التغييرات لم تُنشر بعد." : "Preview: these changes are not published yet."}</div> : null}
        {announce ? <div class="bar">{announce}</div> : null}
        <header class={`site${theme.header?.style && theme.header.style !== "solid" ? ` hdr-${theme.header.style}` : ""}${theme.header?.sticky ? " sticky" : ""}`}>
          <div class="wrap">
            <a class="logo" href="/">{logoUrl ? <img src={logoUrl} alt={logo} height="36" /> : logo}</a>
            <form class="search" action="/products" method="get" role="search">
              <label class="sr" for="q">{ctx.t.search}</label>
              <input id="q" name="q" type="search" placeholder={ctx.t.search} />
            </form>
            <nav class="nav" aria-label="Main">
              <a href="/products">{ctx.t.shop}</a>
              {(site?.navigation?.header ?? []).map((n: any) => <a href={n.href}>{tx(ctx.locale, n.label)}</a>)}
              <a href={ctx.loggedIn ? "/account" : "/account/login"} class="acct-link" aria-label={ctx.t.account}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" style="vertical-align:-3px;margin-inline-end:4px"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></svg>{ctx.t.account}</a>
              <a href="/cart">{ctx.t.cart} ({ctx.cartCount})</a>
              <a href={`/lang/${other}?next=${encodeURIComponent(ctx.path)}`} lang={other}>{ctx.t.language}</a>
            </nav>
          </div>
        </header>
        <main id="main" class="wrap">{children}</main>
        <footer class="site">
          <div class="wrap">
            <FooterSite ctx={ctx} />
            <div>© {new Date().getFullYear()} {(ctx.locale === "ar" && tn.name_ar) || tn.name}{tn.demo_data !== false ? ` · ${ctx.t.demo}` : ""}</div>
            <div class="small">{ctx.t.powered}</div>
          </div>
        </footer>
      </body>
    </html>
    </>
  )
}

export function variantPrice(p: any) {
  const v = p.variants?.[0]
  return { amount: v?.calculated_price?.calculated_amount ?? null, currency: v?.calculated_price?.currency_code ?? "bhd", variant: v }
}

export const ProductCard: FC<{ p: any; ctx: Ctx }> = ({ p, ctx }) => {
  const { amount, currency, variant } = variantPrice(p)
  const title = loc(ctx.locale, p.title, p.metadata?.title_ar)
  const stock = variant?.manage_inventory ? Number(variant.inventory_quantity ?? 0) : null
  return (
    <a class="card" href={`/products/${p.handle}`}>
      <div class="img">{p.thumbnail ? <Pic src={p.thumbnail} alt={title} sizes="(max-width: 760px) 50vw, 260px" /> : null}</div>
      <div class="body">
        <h3>{title}</h3>
        <div class="price">{money(amount, currency, ctx.locale)}</div>
        {stock !== null && stock <= 0 ? <div class="small muted">{ctx.t.out_of_stock}</div> : stock !== null && stock <= 5 ? <div class="small muted">{fmt(ctx.t.only_left, stock)}</div> : null}
      </div>
    </a>
  )
}

export const Totals: FC<{ o: any; ctx: Ctx }> = ({ o, ctx }) => (
  <div class="totals">
    <div><span>{ctx.t.subtotal}</span><span class="price">{money(Number(o.item_total ?? o.subtotal ?? 0), o.currency_code, ctx.locale)}</span></div>
    {Number(o.discount_total) > 0 ? <div><span>{ctx.t.discount}</span><span class="price">-{money(Number(o.discount_total), o.currency_code, ctx.locale)}</span></div> : null}
    <div><span>{ctx.t.shipping}</span><span class="price">{money(Number(o.shipping_total ?? 0), o.currency_code, ctx.locale)}</span></div>
    <div><span>{ctx.t.tax}</span><span class="price">{money(Number(o.tax_total ?? 0), o.currency_code, ctx.locale)}</span></div>
    <div class="grand"><span>{ctx.t.total}</span><span class="price">{money(Number(o.total ?? 0), o.currency_code, ctx.locale)}</span></div>
  </div>
)
