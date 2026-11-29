import type { Child, FC } from "hono/jsx"
import { raw } from "hono/html"
import { money, loc, fmt, type Dict, type Locale } from "./i18n"
import { FooterSite, localizedName, tx } from "./site"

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
}

/** Theme tokens come from the tenant record; dark mode is derived, not stored. */
function themeCss(theme: any) {
  const c = { primary: "#111827", accent: "#2563eb", background: "#ffffff", surface: "#f9fafb", text: "#111827", muted: "#6b7280", ...(theme?.colors ?? {}) }
  const latin = theme?.font_latin ?? "Inter"
  const arabic = theme?.font_arabic ?? "IBM Plex Sans Arabic"
  const serif = /Lora|Amiri/.test(latin + arabic)
  return `:root{--primary:${c.primary};--accent:${c.accent};--bg:${c.background};--surface:${c.surface};--text:${c.text};--muted:${c.muted};--line:color-mix(in srgb,var(--text) 12%,transparent);--radius:${theme?.radius ?? "8px"};--font:"${latin}","${arabic}",${serif ? "Georgia,serif" : "system-ui,sans-serif"};--on-primary:#fff}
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
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}`

export const Layout: FC<{ ctx: Ctx; title: string; description?: string; jsonLd?: object; children?: Child; canonical?: string }> = ({ ctx, title, description, jsonLd, children, canonical }) => {
  const tn = ctx.tenant
  const theme = tn.theme ?? {}
  const fonts = [theme.font_latin ?? "Inter", theme.font_arabic ?? "IBM Plex Sans Arabic"].map((f) => FONTS[f]).filter(Boolean)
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
      <body class={`layout-${theme.layout ?? "grid"}`}>
        <a class="sr" href="#main">Skip to content</a>
        {ctx.preview ? <div class="bar preview">{ctx.locale === "ar" ? "معاينة: هذه التغييرات لم تُنشر بعد." : "Preview: these changes are not published yet."}</div> : null}
        {announce ? <div class="bar">{announce}</div> : null}
        <header class="site">
          <div class="wrap">
            <a class="logo" href="/">{logoUrl ? <img src={logoUrl} alt={logo} height="36" /> : logo}</a>
            <form class="search" action="/products" method="get" role="search">
              <label class="sr" for="q">{ctx.t.search}</label>
              <input id="q" name="q" type="search" placeholder={ctx.t.search} />
            </form>
            <nav class="nav" aria-label="Main">
              <a href="/products">{ctx.t.shop}</a>
              {(site?.navigation?.header ?? []).map((n: any) => <a href={n.href}>{tx(ctx.locale, n.label)}</a>)}
              <a href={ctx.loggedIn ? "/account" : "/account/login"}>{ctx.t.account}</a>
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
      <div class="img">{p.thumbnail ? <img src={p.thumbnail} alt={title} loading="lazy" width="400" height="400" /> : null}</div>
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
