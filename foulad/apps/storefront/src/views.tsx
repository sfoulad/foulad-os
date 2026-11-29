import type { Child, FC } from "hono/jsx"
import { raw } from "hono/html"
import { money, loc, fmt, type Dict, type Locale } from "./i18n"
import { FooterSite, Pic, localizedName, tx } from "./site"

export type Ctx = { tenant: any; locale: Locale; t: Dict; path: string; cartCount: number; loggedIn: boolean; origin: string; site?: any; preview?: boolean; hideTabs?: boolean; toast?: { text: string; href?: string; link?: string } | null; ogType?: string }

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
  const c = { primary: "#111111", accent: "#111111", background: "#ffffff", surface: "#f6f6f7", text: "#111111", muted: "#6e6e73", ...(theme?.colors ?? {}) }
  const latin = theme?.font_latin ?? "Inter"
  const arabic = theme?.font_arabic ?? "IBM Plex Sans Arabic"
  const serif = SERIF.test(latin + arabic)
  const head = theme?.heading_font ?? latin
  const g = theme?.gradient ?? { from: c.primary, to: c.accent, angle: 135 }
  const btn = theme?.button_style === "pill" ? "999px" : theme?.button_style === "square" ? "0px" : "var(--radius)"
  const scale = theme?.type_scale === "large" ? 1.12 : theme?.type_scale === "compact" ? 0.94 : 1
  const dark = `--bg:#0f0f10;--surface:#19191b;--text:#f2f2f2;--muted:#a1a1a6;--soft:#1f1f22`
  const scheme = theme?.color_scheme ?? "light"
  return `:root{--primary:${c.primary};--accent:${c.accent};--bg:${c.background};--surface:${c.surface};--text:${c.text};--muted:${c.muted};--soft:color-mix(in srgb,var(--text) 4%,var(--bg));--line:color-mix(in srgb,var(--text) 10%,transparent);--radius:${theme?.radius ?? "8px"};--font:"${latin}","${arabic}",${serif ? "Georgia,serif" : "system-ui,sans-serif"};--head:"${head}","${arabic}",${SERIF.test(head) ? "Georgia,serif" : "system-ui,sans-serif"};--grad:linear-gradient(${g.angle ?? 135}deg,${g.from},${g.to});--btn-radius:${btn};--scale:${scale};--on-primary:#fff;color-scheme:${scheme === "dark" ? "dark" : "light"}}
${scheme === "auto" ? `@media (prefers-color-scheme:dark){:root{${dark};color-scheme:dark}}` : scheme === "dark" ? `:root{${dark}}` : ""}`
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
header.site .wrap.hdr{display:flex;align-items:center;gap:6px;min-height:60px;flex-wrap:nowrap}.hdr .logo{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.hdr .nav a{margin-inline-start:18px}.hdr .search{max-width:300px}.icon{position:relative;display:inline-flex;align-items:center;justify-content:center;min-width:44px;min-height:44px;text-decoration:none;color:inherit}.icon .lang{font-weight:700;font-size:14px}
.badge{position:absolute;top:4px;inset-inline-end:2px;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:var(--accent);color:#111;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center}
.tabbar{display:none}
@media (max-width:760px){.desk{display:none!important}.tabbar{display:grid;grid-template-columns:repeat(4,1fr);position:fixed;inset-inline:0;bottom:0;z-index:20;background:color-mix(in srgb,var(--bg) 94%,transparent);backdrop-filter:saturate(1.6) blur(14px);border-top:1px solid var(--line);padding-bottom:env(safe-area-inset-bottom)}
.tabbar a{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:56px;font-size:11px;text-decoration:none;color:var(--muted)}.tabbar a.on{color:var(--text);font-weight:600}.tabbar .badge{top:4px;inset-inline-end:calc(50% - 22px)}
body:has(.tabbar){padding-bottom:calc(64px + env(safe-area-inset-bottom))}header.site .logo{font-size:18px}
.chips{flex-wrap:nowrap;overflow-x:auto;margin:14px -16px;padding:0 16px;scrollbar-width:none}.chips .chip{white-space:nowrap;min-height:40px;display:inline-flex;align-items:center}.hero{padding:20px 0 8px}.hero h1{font-size:26px}}
@media (min-width:761px){.mob{display:none!important}}
.stack{display:grid;gap:10px}.linkish{background:none;border:0;padding:6px 0;color:var(--muted);cursor:pointer;font:inherit;text-decoration:underline}
.search-page input{font-size:18px;padding:14px 16px;border-radius:999px;margin:16px 0}h2.sub{font-size:15px;color:var(--muted);font-weight:600;margin:20px 0 8px}
.list-nav{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:var(--radius);overflow:hidden}.list-nav a{display:flex;justify-content:space-between;align-items:center;min-height:52px;padding:0 16px;text-decoration:none;border-bottom:1px solid var(--line)}.list-nav a:last-child{border-bottom:0}
.pdp{grid-template-columns:1.1fr 1fr;align-items:start}.pgallery{display:grid;grid-auto-flow:column;grid-auto-columns:100%;overflow-x:auto;scroll-snap-type:x mandatory;border-radius:var(--radius);background:var(--surface)}.pgallery figure{margin:0;position:relative;scroll-snap-align:center;aspect-ratio:1}.pgallery img{width:100%;height:100%;object-fit:cover}.pgallery figcaption{position:absolute;bottom:10px;inset-inline-end:10px;padding:2px 10px;border-radius:999px;background:rgba(0,0,0,.55);color:#fff;font-size:12px}.pgallery .noimg{background:var(--surface)}
.pinfo h1{font-size:clamp(22px,3.4vw,30px);margin:6px 0}.price.big{font-size:22px;margin:4px 0}.heart{font-size:24px;border:0;background:none;cursor:pointer;color:var(--text)}
.opts{border:0;padding:0;margin:14px 0;display:flex;flex-wrap:wrap;gap:8px}.opts legend{font-weight:600;font-size:14px;margin-bottom:6px}.opts label{position:relative}.opts input{position:absolute;opacity:0}.opts span{display:inline-flex;min-height:44px;align-items:center;padding:0 16px;border:1px solid var(--line);border-radius:999px;cursor:pointer}.opts input:checked+span{border-color:var(--text);box-shadow:inset 0 0 0 1px var(--text);font-weight:600}.opts input:focus-visible+span{outline:3px solid var(--accent)}.opts .off span{opacity:.45;text-decoration:line-through}
.buybar{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:14px 0}.buybar .btn{min-height:48px}.desc{margin:18px 0;color:var(--text)}.ship{border-top:1px solid var(--line);padding:14px 0}.ship summary{cursor:pointer;font-weight:600}
.stepper{display:inline-flex;align-items:center;border:1px solid var(--line);border-radius:999px}.stepper button{width:40px;height:40px;border:0;background:none;font-size:18px;cursor:pointer;color:var(--text)}.stepper span{min-width:24px;text-align:center;font-weight:600}
.co-title{margin:20px 0 8px}.co-sec{border:1px solid var(--line);border-radius:var(--radius);padding:16px 18px;margin:12px 0;background:var(--bg)}.co-sec.open{border-color:var(--text)}.co-head{display:flex;justify-content:space-between;align-items:center}.co-head h2{font-size:17px;margin:0;display:flex;align-items:center;gap:10px}.co-n{display:inline-flex;width:26px;height:26px;border-radius:999px;align-items:center;justify-content:center;background:var(--surface);font-size:13px}.co-sec.open .co-n,.co-sec.done .co-n{background:var(--text);color:var(--bg)}.co-sec form{margin-top:12px}
.seg{border:0;padding:0;margin:4px 0;display:grid;grid-template-columns:1fr 1fr;gap:8px}.seg legend{font-weight:600;font-size:14px;margin-bottom:6px}.seg label{display:flex;gap:8px;align-items:center;min-height:48px;padding:0 14px;border:1px solid var(--line);border-radius:var(--radius);cursor:pointer}.seg input{width:auto}.seg label:has(input:checked){border-color:var(--text);font-weight:600}
.big-cta{width:100%;min-height:52px;font-size:17px;margin-top:14px}.co-sum{position:sticky;top:76px}
.confirm{text-align:center;padding:28px 0}.confirm .ok-mark{width:56px;height:56px;border-radius:999px;background:var(--text);color:var(--bg);display:inline-flex;align-items:center;justify-content:center;font-size:28px}
@media (max-width:760px){.pdp{grid-template-columns:1fr;gap:16px;padding-top:8px}.buybar{position:fixed;inset-inline:0;bottom:calc(56px + env(safe-area-inset-bottom));z-index:15;margin:0;padding:10px 16px;background:color-mix(in srgb,var(--bg) 94%,transparent);backdrop-filter:blur(12px);border-top:1px solid var(--line)}.pinfo{padding-bottom:84px}.co-sum{position:static;order:-1}.co{display:flex;flex-direction:column}}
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

/* ---- Sedra minimal default (2026-11-29): white surfaces, dark type, brand colour only on actions ---- */
const MINIMAL_CSS = `body{font-size:calc(15px*var(--scale));-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
h1{font-size:clamp(22px,3.2vw,30px);line-height:1.2;letter-spacing:-.02em}h2{font-size:clamp(18px,2.4vw,22px);letter-spacing:-.01em}
header.site{background:color-mix(in srgb,var(--bg) 92%,transparent);color:var(--text);border-bottom:1px solid var(--line)}header.site.sticky{background:color-mix(in srgb,var(--bg) 90%,transparent);backdrop-filter:saturate(1.8) blur(16px)}
header.site.hdr-solid{background:var(--primary);color:var(--on-primary);border-bottom:0}header.site.hdr-transparent{background:transparent;border-bottom:0}
header.site .wrap.hdr{min-height:58px;gap:4px}.logo{font-size:19px;letter-spacing:.02em}.hdr .nav a{font-size:14px;font-weight:500;color:var(--muted)}.hdr .nav a:hover{color:var(--text);text-decoration:none}
.hdr .search input{background:var(--soft);border:0;border-radius:999px;padding:9px 16px;font-size:14px}
.bar{background:var(--text);color:var(--bg);font-size:12.5px;letter-spacing:.01em}.badge{background:var(--primary);color:var(--on-primary)}.badge[hidden]{display:none}
.btn{min-height:44px;border-radius:var(--btn-radius);font-size:15px;box-shadow:none}.btn:hover{transform:none;box-shadow:none;filter:brightness(1.08)}.btn.ghost{background:var(--bg);border:1px solid var(--line)}.btn.accent{background:var(--primary);color:var(--on-primary)}.btn.block{width:100%}
input,select,textarea{border-radius:12px;min-height:46px;border-color:var(--line)}input:focus,select:focus{outline:2px solid var(--text);outline-offset:0;border-color:transparent}
.hero{padding:28px 0 8px}.hero h1{font-size:clamp(24px,4vw,40px)}.hero p{font-size:16px}
.chips{gap:8px;margin:12px 0}.chip{border:0;background:var(--soft);color:var(--text);font-weight:500;padding:8px 14px;min-height:36px;display:inline-flex;align-items:center}.chip.on{background:var(--text);color:var(--bg)}
.grid{grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:24px 16px;margin:12px 0 40px}
.pc{position:relative;display:flex;flex-direction:column;background:transparent;border:0;border-radius:0;overflow:visible}
.pc .media{position:relative;display:block;aspect-ratio:1;border-radius:calc(var(--radius) + 6px);overflow:hidden;background:var(--soft)}.pc .media img{width:100%;height:100%;object-fit:contain;transition:transform .5s ease}.pc:hover .media img{transform:scale(1.03)}
.pc .tag{position:absolute;top:10px;inset-inline-start:10px;padding:3px 9px;border-radius:999px;font-size:11.5px;font-weight:600;background:var(--bg);color:var(--text)}.pc .tag.out{background:var(--text);color:var(--bg)}
.pc .info{padding:10px 2px 0;display:flex;flex-direction:column;gap:2px;flex:1}.pc .name{font-size:14.5px;font-weight:500;line-height:1.35;text-decoration:none;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:2.7em}
.pc .price{font-size:15px;font-weight:700}.pc .low{font-size:12px;color:#b42318}.pc .act{margin-top:8px}.pc .act .btn{width:100%;min-height:40px;font-size:14px}.pc .act .btn.ghost{color:var(--muted)}
.pc .fav{position:absolute;top:6px;inset-inline-end:6px;z-index:2}.pc .fav button{width:36px;height:36px;border-radius:999px;border:0;background:color-mix(in srgb,var(--bg) 85%,transparent);cursor:pointer;font-size:17px;color:var(--text)}
details.sheet>summary{list-style:none}details.sheet>summary::-webkit-details-marker{display:none}
details.sheet[open]>summary::before{content:"";position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:40;animation:sd-fade .2s ease both}
details.sheet .panel-sheet{position:fixed;inset-inline:0;bottom:0;z-index:41;background:var(--bg);color:var(--text);border-radius:20px 20px 0 0;padding:18px 18px calc(18px + env(safe-area-inset-bottom));max-height:80vh;overflow:auto;box-shadow:0 -10px 40px rgba(0,0,0,.15);animation:sd-up .25s cubic-bezier(.2,.7,.2,1) both}
@keyframes sd-up{from{transform:translateY(40px);opacity:.4}to{transform:none;opacity:1}}
.panel-sheet .grip{width:40px;height:4px;border-radius:9px;background:var(--line);margin:0 auto 12px}.panel-sheet h3{margin:0 0 4px;font-size:17px}.panel-sheet .row{flex-wrap:nowrap}
@media (min-width:761px){details.sheet .panel-sheet{inset-inline:auto;left:50%;top:50%;bottom:auto;transform:translate(-50%,-50%);width:420px;border-radius:20px;animation:sd-fade .2s ease both}[dir=rtl] details.sheet .panel-sheet{left:auto;right:50%;transform:translate(50%,-50%)}}
.toast{position:fixed;inset-inline:16px;bottom:calc(76px + env(safe-area-inset-bottom));z-index:50;max-width:440px;margin:0 auto;display:flex;gap:12px;align-items:center;justify-content:space-between;padding:12px 16px;border-radius:14px;background:var(--text);color:var(--bg);box-shadow:0 12px 30px rgba(0,0,0,.2);animation:sd-up .3s ease both}.toast a{color:var(--bg);font-weight:700}
@media (min-width:761px){.toast{bottom:24px}}
.rail{grid-auto-columns:minmax(160px,200px);gap:14px}.sec-head{margin-top:8px}.sec-head h2{margin:0}.sec-head .more{color:var(--muted);font-size:14px}
.tools{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:4px 0}.tools .sorts{display:flex;gap:6px;flex-wrap:wrap}
.pdp .pgallery{border-radius:calc(var(--radius) + 8px);background:var(--soft)}.pdp .pgallery img{object-fit:contain}.thumbrow{display:flex;gap:8px;margin-top:10px;overflow-x:auto}.thumbrow a{flex:0 0 64px;height:64px;border-radius:12px;overflow:hidden;background:var(--soft)}.thumbrow img{width:100%;height:100%;object-fit:contain}
.meta-list{list-style:none;padding:0;margin:14px 0;border-top:1px solid var(--line)}.meta-list>li{border-bottom:1px solid var(--line)}.meta-list details{padding:14px 0}.meta-list summary{cursor:pointer;font-weight:600;display:flex;justify-content:space-between}.meta-list summary::after{content:"+";color:var(--muted)}.meta-list details[open] summary::after{content:"−"}
.share{display:flex;gap:8px;flex-wrap:wrap}.share a,.share button{display:inline-flex;align-items:center;min-height:36px;padding:0 12px;border-radius:999px;background:var(--soft);text-decoration:none;font-size:13px;border:0;cursor:pointer;color:var(--text)}
.stockline{display:inline-flex;align-items:center;gap:6px;font-size:13px}.stockline::before{content:"";width:8px;height:8px;border-radius:9px;background:#12b76a}.stockline.out::before{background:#b42318}.stockline.low::before{background:#f79009}
.panel{background:var(--bg);border-radius:16px}.co-sec{border-radius:16px}.feature{background:var(--soft);border:0}.cat{background:var(--soft);color:var(--text);min-height:96px;font-weight:600}
.sheet-auth{max-width:440px;margin:24px auto}.notice{padding:14px 16px;border-radius:14px;background:var(--soft);margin:12px 0}
footer.site{margin-top:32px;background:var(--soft);border-top:0}footer.site .cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:18px;margin-bottom:18px}footer.site .cols a{text-decoration:none;color:var(--muted);display:block;padding:3px 0}footer.site h4{margin:0 0 6px;color:var(--text);font-size:14px}
@media (max-width:760px){.grid{grid-template-columns:repeat(2,1fr);gap:18px 12px}.pc .name{font-size:13.5px}.pc .act .btn{min-height:38px;font-size:13px}.hdr .logo{font-size:17px}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}`


const I = {
  search: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>,
  user: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></svg>,
  bag: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M5 8h14l-1 12H6L5 8Z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>,
  home: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m3 11 9-7 9 7" /><path d="M5 10v10h14V10" /></svg>,
  grid: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></svg>,
}

export const Layout: FC<{ ctx: Ctx; title: string; description?: string; jsonLd?: object; children?: Child; canonical?: string }> = ({ ctx, title, description, jsonLd, children, canonical }) => {
  const tn = ctx.tenant
  // Design tokens come from the website configuration being shown (published, or the draft in a preview).
  const b = ctx.site?.branding
  const theme = b ? { ...(tn.theme ?? {}), colors: b.colors, radius: b.radius, font_latin: b.font_latin, font_arabic: b.font_arabic, heading_font: b.heading_font, gradient: b.gradient, button_style: b.button_style, type_scale: b.type_scale, motion: b.motion, header: b.header, color_scheme: b.color_scheme } : tn.theme ?? {}
  const fonts = [...new Set([theme.font_latin ?? "Inter", theme.font_arabic ?? "IBM Plex Sans Arabic", theme.heading_font].filter(Boolean))].map((f) => FONTS[f as string]).filter(Boolean)
  const other: Locale = ctx.locale === "ar" ? "en" : "ar"
  const site = ctx.site
  const logo = site ? localizedName(ctx) : theme.logo_text?.[ctx.locale] ?? tn.name
  const logoUrl = site?.branding?.logo_url ?? null
  const announce = site ? tx(ctx.locale, site.announcement) : tn.content?.announcement?.[ctx.locale]
  const ogImage = (ctx as any).ogImage ?? site?.seo?.image_url ?? null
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
        <meta property="og:type" content={ctx.ogType ?? "website"} />
        <meta property="og:url" content={canonical ?? ctx.origin + ctx.path} />
        <meta property="og:locale" content={ctx.locale === "ar" ? "ar_BH" : "en_BH"} />
        <meta name="twitter:card" content={ogImage ? "summary_large_image" : "summary"} />
        <meta property="og:site_name" content={tn.name} />
        {description ? <meta property="og:description" content={description} /> : null}
        <link rel="canonical" href={canonical ?? ctx.origin + ctx.path} />
        <link rel="alternate" hreflang="en" href={`${ctx.origin}${ctx.path}${ctx.path.includes("?") ? "&" : "?"}lang=en`} />
        <link rel="alternate" hreflang="ar" href={`${ctx.origin}${ctx.path}${ctx.path.includes("?") ? "&" : "?"}lang=ar`} />
        {ogImage ? <meta property="og:image" content={ogImage} /> : null}
        {site?.branding?.favicon_url ? <link rel="icon" href={site.branding.favicon_url} /> : null}
        {ctx.preview ? <meta name="robots" content="noindex" /> : null}
        <meta name="theme-color" content={theme.colors?.background ?? "#ffffff"} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
        {fonts.length ? <link rel="stylesheet" href={`https://fonts.googleapis.com/css2?${fonts.map((f) => `family=${f}`).join("&")}&display=swap`} /> : null}
        <style>{raw(themeCss(theme) + BASE_CSS + MINIMAL_CSS)}</style>
        {jsonLd ? <script type="application/ld+json">{raw(JSON.stringify(jsonLd).replace(/</g, "\\u003c"))}</script> : null}
      </head>
      <body class={`layout-${theme.layout ?? "grid"} motion-${theme.motion ?? "subtle"}`}>
        <a class="sr" href="#main">Skip to content</a>
        {ctx.preview ? <div class="bar preview">{ctx.locale === "ar" ? "معاينة: هذه التغييرات لم تُنشر بعد." : "Preview: these changes are not published yet."}</div> : null}
        {announce ? <div class="bar">{announce}</div> : null}
        <header class={`site${theme.header?.style ? ` hdr-${theme.header.style}` : ""}${theme.header?.sticky !== false ? " sticky" : ""}`}>
          <div class="wrap hdr">
            <a class="logo" href="/">{logoUrl ? <img src={logoUrl} alt={logo} height="36" /> : logo}</a>
            <nav class="nav desk" aria-label="Main">
              <a href="/products">{ctx.t.shop}</a>
              {(site?.navigation?.header ?? []).map((n: any) => <a href={n.href}>{tx(ctx.locale, n.label)}</a>)}
            </nav>
            <span class="grow" />
            <form class="search desk" action="/products" method="get" role="search">
              <label class="sr" for="q">{ctx.t.search}</label>
              <input id="q" name="q" type="search" placeholder={ctx.t.search} />
            </form>
            <a class="icon mob" href="/search" aria-label={ctx.t.search}>{I.search}</a>
            <a class="icon" href={`/lang/${other}?next=${encodeURIComponent(ctx.path)}`} lang={other}><span class="lang">{other === "ar" ? "ع" : "EN"}</span></a>
            <a class="icon desk" href={ctx.loggedIn ? "/account" : "/account/login"} aria-label={ctx.t.account}>{I.user}</a>
            <a class="icon desk" href="/cart" aria-label={`${ctx.t.cart} (${ctx.cartCount})`}>{I.bag}<span class="badge" data-cart-count hidden={!ctx.cartCount}>{ctx.cartCount}</span></a>
          </div>
        </header>
        <main id="main" class="wrap">{children}</main>
        <footer class="site">
          <div class="wrap">
            <div class="cols">
              <div><h4>{ctx.locale === "ar" ? "تسوّق" : "Shop"}</h4><a href="/products">{ctx.t.all}</a><a href="/search">{ctx.t.search}</a><a href={ctx.loggedIn ? "/account/wishlist" : "/account/login"}>{ctx.locale === "ar" ? "المفضلة" : "Wishlist"}</a></div>
              <div><h4>{ctx.locale === "ar" ? "المساعدة" : "Help"}</h4><a href="/policies#shipping">{ctx.locale === "ar" ? "الشحن والتوصيل" : "Shipping & delivery"}</a><a href="/policies#returns">{ctx.locale === "ar" ? "الاستبدال والإرجاع" : "Returns"}</a><a href="/contact">{ctx.locale === "ar" ? "تواصل معنا" : "Contact us"}</a></div>
              <div><h4>{ctx.t.account}</h4><a href={ctx.loggedIn ? "/account" : "/account/login"}>{ctx.loggedIn ? ctx.t.account : ctx.t.sign_in}</a><a href={ctx.loggedIn ? "/account/orders" : "/account/login?next=%2Faccount%2Forders"}>{ctx.locale === "ar" ? "طلباتي" : "My orders"}</a></div>
            </div>
            <FooterSite ctx={ctx} />
            <div class="small">© {new Date().getFullYear()} {(ctx.locale === "ar" && tn.name_ar) || tn.name}{tn.demo_data !== false ? ` · ${ctx.t.demo}` : ""} · {ctx.t.powered}</div>
          </div>
        </footer>
        {ctx.toast ? <div class="toast" role="status"><span>{ctx.toast.text}</span>{ctx.toast.href ? <a href={ctx.toast.href}>{ctx.toast.link}</a> : null}</div> : null}
        {!ctx.hideTabs ? (
          <nav class="tabbar" aria-label={ctx.locale === "ar" ? "التنقل" : "Navigation"}>
            {[["/", I.home, ctx.locale === "ar" ? "الرئيسية" : "Home"], ["/products", I.grid, ctx.locale === "ar" ? "تصفح" : "Browse"], ["/cart", I.bag, ctx.t.cart], [ctx.loggedIn ? "/account" : "/account/login", I.user, ctx.t.account]].map(([href, icon, label]: any) => {
              const on = href === "/" ? ctx.path === "/" || ctx.path.startsWith("/?") : ctx.path.startsWith(href)
              return <a href={href} class={on ? "on" : ""} aria-current={on ? "page" : undefined}>{icon}<span>{label}</span>{href === "/cart" ? <span class="badge" data-cart-count hidden={!ctx.cartCount}>{ctx.cartCount}</span> : null}</a>
            })}
          </nav>
        ) : null}
        <script src="/s.js" defer></script>
      </body>
    </html>
    </>
  )
}

export function variantPrice(p: any) {
  const v = p.variants?.[0]
  return { amount: v?.calculated_price?.calculated_amount ?? null, currency: v?.calculated_price?.currency_code ?? "bhd", variant: v }
}

/** Sellable stock of a variant: null when the business does not track stock for it. */
export const stockOf = (v: any): number | null => (v?.manage_inventory ? Math.max(0, Number(v.inventory_quantity ?? 0)) : null)
export const purchasable = (v: any) => { const s = stockOf(v); return s === null || s > 0 }
const optLabel = (v: any) => (v.options?.length ? v.options.map((o: any) => o.value).join(" / ") : v.title)

/**
 * The one product card used everywhere (home sections, categories, search, related and recently viewed).
 * Image, name, price and availability, plus direct purchase: one tap adds a single-variant product; products with
 * options open a small sheet to choose; sold-out products show it and cannot be added; bookable items link to
 * booking. Works without JavaScript (forms); /s.js only makes adding instant.
 */
export const ProductCard: FC<{ p: any; ctx: Ctx; eager?: boolean }> = ({ p, ctx, eager }) => {
  const ar = ctx.locale === "ar"
  const variants: any[] = p.variants ?? []
  const { amount, currency } = variantPrice(p)
  const title = loc(ctx.locale, p.title, p.metadata?.title_ar)
  const href = `/products/${p.handle}`
  const sellable = variants.filter(purchasable)
  const soldOut = variants.length > 0 && !sellable.length
  const tracked = variants.map(stockOf).filter((x): x is number => x !== null)
  const low = !soldOut && tracked.length === variants.length && tracked.length ? Math.max(...tracked) : null
  const bookable = p.metadata?.bookable === true
  const back = ctx.path
  return (
    <article class="pc">
      <a class="media" href={href} tabindex={-1} aria-hidden="true">
        {p.thumbnail ? <Pic src={p.thumbnail} alt="" eager={eager} sizes="(max-width: 760px) 50vw, 240px" /> : null}
        {soldOut ? <span class="tag out">{ar ? "نفد" : "Sold out"}</span> : null}
      </a>
      <form class="fav" method="post" action="/account/wishlist"><input type="hidden" name="product_id" value={p.id} /><input type="hidden" name="back" value={back} /><button type="submit" aria-label={ar ? `أضف ${title} إلى المفضلة` : `Save ${title}`}>♡</button></form>
      <div class="info">
        <a class="name" href={href}>{title}</a>
        <span class="price">{money(amount, currency, ctx.locale)}</span>
        {low !== null && low <= 5 ? <span class="low">{fmt(ctx.t.only_left, low)}</span> : null}
        <div class="act">
          {bookable ? <a class="btn ghost" href={href}>{ar ? "احجز" : "Book"}</a>
            : soldOut ? <button class="btn ghost" type="button" disabled>{ar ? "نفدت الكمية" : "Sold out"}</button>
            : sellable.length === 1 && variants.length === 1 ? (
              <form method="post" action="/cart/add" data-add>
                <input type="hidden" name="variant_id" value={sellable[0].id} /><input type="hidden" name="quantity" value="1" /><input type="hidden" name="back" value={back} />
                <button class="btn" type="submit">{ctx.t.add_to_cart}</button>
              </form>
            ) : (
              <details class="sheet">
                <summary class="btn">{ar ? "اختر" : "Choose"}</summary>
                <div class="panel-sheet" role="dialog" aria-label={title}>
                  <div class="grip" />
                  <h3>{title}</h3>
                  <p class="small muted">{money(amount, currency, ctx.locale)}</p>
                  <form method="post" action="/cart/add" data-add class="stack">
                    <input type="hidden" name="back" value={back} /><input type="hidden" name="quantity" value="1" />
                    <fieldset class="opts">
                      <legend>{ar ? "الخيار" : "Option"}</legend>
                      {variants.map((v, i) => <label class={purchasable(v) ? "" : "off"}><input type="radio" name="variant_id" value={v.id} required checked={v.id === sellable[0]?.id && i >= 0} disabled={!purchasable(v)} /><span>{optLabel(v)}</span></label>)}
                    </fieldset>
                    <button class="btn block" type="submit">{ctx.t.add_to_cart}</button>
                    <a class="small muted" href={href}>{ar ? "عرض التفاصيل" : "View details"}</a>
                  </form>
                </div>
              </details>
            )}
        </div>
      </div>
    </article>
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
