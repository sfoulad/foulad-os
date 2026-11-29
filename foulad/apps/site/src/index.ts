/**
 * sedra.one public site: home, privacy policy, terms, support. Bilingual (EN / سيدرا AR).
 * Static, no cookies, no scripts, no tracking.
 */

const LOGO = "https://media.sedra.one/media/brand/sedra-icon-transparent-512.png"
const UPDATED = "28 November 2026"
const CONTACT = "privacy@sedra.one" // Cloudflare Email Routing -> owner inbox

type Lang = "en" | "ar"

// Midad design family (midad.one): Figtree / Tajawal, black and white, frosted nav, pill buttons.
const FONTS = "https://fonts.bunny.net/css?family=figtree:400,500,600,700,800|tajawal:400,500,700,800&display=swap"
const css = `:root{--ink:#000;--text:#1d1d1f;--muted:#6e6e73;--line:#e5e5e7;--paper:#f5f5f7;--white:#fff;--wrap:1080px;--sec:clamp(40px,7vw,88px);
--slate-50:#f8fafc;--slate-200:#e2e8f0;--slate-300:#cbd5e1;--slate-400:#94a3b8;--slate-500:#64748b;--slate-600:#475569;--slate-700:#334155;--slate-900:#0f172a;color-scheme:light}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--white);color:var(--text);font:17px/1.5 Figtree,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased;overflow-x:hidden}
body.ar{font-family:Tajawal,ui-sans-serif,system-ui,sans-serif}
img{display:block;max-width:100%;height:auto}a{color:inherit}h1,h2,h3,p{margin:0}
.skip{position:absolute;inset-inline-start:1rem;top:-4rem;z-index:100;padding:.6rem 1rem;border-radius:999px;background:var(--ink);color:var(--white);text-decoration:none}.skip:focus{top:1rem}
:focus-visible{outline:2px solid var(--ink);outline-offset:3px;border-radius:6px}
.wrap{width:100%;max-width:var(--wrap);margin:0 auto;padding:0 22px}
.eyebrow{font-size:14px;font-weight:600;letter-spacing:.02em;color:var(--muted)}.ar .eyebrow{letter-spacing:0}
.nav{position:sticky;top:0;z-index:50;background:rgb(255 255 255/.78);backdrop-filter:saturate(180%) blur(20px);-webkit-backdrop-filter:saturate(180%) blur(20px);border-bottom:1px solid rgb(0 0 0/.06)}
.nav-in{max-width:var(--wrap);margin:0 auto;padding:0 22px;height:52px;display:flex;align-items:center;justify-content:space-between;gap:1rem}
.brand{display:inline-flex;align-items:center;gap:.5rem;text-decoration:none;font-weight:700;font-size:19px;letter-spacing:-.02em;color:var(--ink)}.ar .brand{letter-spacing:0}
.brand img{width:24px;height:auto}
.nav nav{display:flex;align-items:center;gap:1.5rem;font-size:14px}.nav nav a{text-decoration:none;color:var(--text);opacity:.8;transition:opacity .2s}.nav nav a:hover{opacity:1}
.nav .lang{min-width:36px;min-height:32px;display:inline-grid;place-items:center;padding:0 .7rem;border:1px solid var(--line);border-radius:999px;opacity:1}
@media (max-width:640px){.nav nav a:not(.lang){display:none}.nav nav{gap:.6rem}}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 1.6rem;border-radius:999px;background:var(--ink);color:var(--white);font-weight:600;font-size:16px;text-decoration:none;transition:transform .25s cubic-bezier(.2,.7,.1,1),background .2s}
.btn:hover{background:#2a2a2a;transform:translateY(-1px)}.btn-ghost{background:var(--white);color:var(--ink);box-shadow:inset 0 0 0 1px #d2d2d7}.btn-ghost:hover{background:var(--paper)}
.ctas{display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin-top:32px}
.hero{text-align:center;padding:clamp(40px,7vw,88px) 22px 24px;max-width:var(--wrap);margin:0 auto}
.hero .mark{width:120px;margin:0 auto 22px;filter:drop-shadow(0 12px 24px rgb(0 0 0/.14))}
.hero h1{margin-top:14px;font-size:clamp(40px,7.2vw,84px);line-height:1.03;font-weight:800;letter-spacing:-.045em;color:var(--ink)}.ar .hero h1{letter-spacing:0;line-height:1.2}
.hero h1 .soft{color:#86868b}
.lede{max-width:640px;margin:24px auto 0;font-size:clamp(18px,2.1vw,21px);line-height:1.55;color:var(--muted)}
.band{background:var(--paper);margin-top:var(--sec);padding:var(--sec) 0}
.section-head{text-align:center;max-width:720px;margin:0 auto}.section-head h2{margin-top:10px;font-size:clamp(34px,5vw,56px);line-height:1.07;font-weight:800;letter-spacing:-.035em;color:var(--ink)}.ar .section-head h2{letter-spacing:0;line-height:1.25}
.cards{list-style:none;padding:0;margin:clamp(32px,5vw,56px) 0 0;display:grid;grid-template-columns:repeat(4,1fr);gap:18px}
@media (max-width:900px){.cards{grid-template-columns:repeat(2,1fr)}}@media (max-width:560px){.cards{grid-template-columns:1fr}}
.card{background:var(--white);border-radius:22px;padding:28px 24px 30px;transition:transform .35s cubic-bezier(.2,.7,.1,1),box-shadow .35s}
.card:hover{transform:translateY(-4px);box-shadow:0 18px 40px rgb(0 0 0/.08)}
.card h3{font-size:19px;font-weight:700;letter-spacing:-.01em;color:var(--ink)}.ar .card h3{letter-spacing:0}
.card p{margin-top:12px;font-size:15px;line-height:1.55;color:var(--muted)}
.foot{border-top:1px solid var(--line);background:var(--paper);font-size:14px}
.foot-grid{display:grid;grid-template-columns:2fr 1fr 1fr;gap:32px;padding-top:48px;padding-bottom:32px}@media (max-width:640px){.foot-grid{grid-template-columns:1fr 1fr}}
.foot .tagline{margin-top:12px;max-width:22em;color:var(--muted);line-height:1.6}
.foot h2{font-size:13px;font-weight:700;color:var(--ink)}
.foot ul{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:8px}.foot ul a{color:var(--muted);text-decoration:none}.foot ul a:hover{color:var(--ink)}
.legal-row{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;padding-top:20px;padding-bottom:36px;border-top:1px solid var(--line);color:var(--muted);font-size:12px}
.draft{max-width:var(--wrap);margin:16px auto 0;padding:10px 16px;border-radius:999px;background:#fff7e6;color:#8a5a00;font-size:13px;text-align:center}
/* legal pages: midad.one/privacy layout */
body.doc{background:var(--slate-50);color:var(--slate-900);line-height:1.5;font-size:16px}
.wide{min-height:100vh;padding:2.5rem 1.5rem}.wide-inner{margin:0 auto;width:100%;max-width:48rem}
.wide-head{margin-bottom:2rem;display:flex;align-items:center;justify-content:space-between}
.doc .brand{font-weight:600;font-size:1.25rem;letter-spacing:-.025em;color:var(--slate-900);gap:.625rem}.doc .brand img{width:36px}
.pill{border:1px solid var(--slate-200);border-radius:9999px;padding:.25rem .75rem;font-size:.875rem;font-weight:500;color:var(--slate-600);text-decoration:none}.pill:hover{border-color:var(--slate-300);color:var(--slate-900)}
.legal{background:#fff;border:1px solid var(--slate-200);box-shadow:0 1px 2px 0 rgb(0 0 0/.05);border-radius:.75rem;padding:2rem 1.75rem;font-size:15px;line-height:1.625;color:var(--slate-700)}
.legal h1{font-size:1.5rem;line-height:2rem;font-weight:600;color:var(--slate-900)}.legal h1+p{margin-top:.25rem;font-size:.875rem;color:var(--slate-500)}
.legal h2{font-size:1.125rem;font-weight:600;color:var(--slate-900)}.legal section{margin-top:2rem}.legal section>*+*{margin-top:.75rem}
.legal strong,.legal b{color:var(--slate-900);font-weight:600}.legal ul{padding-inline-start:1.25rem;list-style:disc;margin:0}.legal li+li{margin-top:.375rem}
.legal a{color:var(--slate-900);text-decoration:underline;text-underline-offset:2px}
.legal .muted{color:var(--slate-500);font-size:.875rem}
.doc-foot{margin-top:1.5rem;font-size:.75rem;color:var(--slate-400);text-align:center}.doc-foot a{color:inherit;text-decoration:none}.doc-foot a:hover{color:var(--slate-600)}.doc-foot a+a{margin-inline-start:1rem}`

const T = {
  en: {
    tagline: "The business platform your AI can operate.",
    intro: "Sedra runs online stores, marketplaces and vending machines for businesses in Bahrain and the GCC, and lets the owner operate them from the Sedra app or by asking an AI assistant they already use.",
    nav: { privacy: "Privacy", terms: "Terms", support: "Support", lang: "العربية" },
    rights: "© 2026 Sedra. Operated by Foulad, Kingdom of Bahrain.",
  },
  ar: {
    tagline: "منصة الأعمال التي يديرها مساعدك الذكي.",
    intro: "سيدرا تشغّل المتاجر الإلكترونية والأسواق وآلات البيع الذاتي للأعمال في البحرين ودول الخليج، وتتيح لصاحب العمل إدارتها من تطبيق سيدرا أو عبر مساعد الذكاء الاصطناعي الذي يستخدمه.",
    nav: { privacy: "الخصوصية", terms: "الشروط", support: "الدعم", lang: "English" },
    rights: "© 2026 سيدرا. تديرها فولاذ، مملكة البحرين.",
  },
}

const PRIVACY: Record<Lang, string> = {
  en: `<h1>Privacy Policy</h1><p class="muted">Last updated ${UPDATED}</p>
<p>This policy explains what Sedra collects, why, and your choices. Sedra is operated by Foulad in the Kingdom of Bahrain and handles personal data in line with Bahrain's Personal Data Protection Law (Law No. 30 of 2018).</p>
<h2>Who this covers</h2><ul><li><b>Business users</b> of the Sedra app (owners, staff, marketplace vendors, applicants).</li><li><b>Shoppers</b> of stores that run on Sedra. For shoppers, the store is responsible for its own customer relationship; Sedra processes the data on the store's behalf.</li></ul>
<h2>What we collect</h2><ul>
<li><b>Sign-in:</b> when you use Sign in with Apple or Google we receive a unique account identifier, your email address (or Apple's private relay address) and your name if you choose to share it. We do not receive or store your Apple or Google password.</li>
<li><b>Business information</b> you provide: business name, contact phone, commercial registration number, products, prices, stock and settings.</li>
<li><b>Orders and customers</b> of stores on Sedra: names, contact and delivery details, items and amounts.</li>
<li><b>Payments:</b> handled by the payment provider. Sedra never receives or stores full card numbers.</li>
<li><b>Device data for notifications:</b> an Apple push token and app version, so we can send the alerts you enable.</li>
<li><b>Activity and security logs:</b> actions performed in a business (by people, integrations or AI assistants) are recorded in an audit log with personal details masked.</li></ul>
<h2>How we use it</h2><ul><li>To provide the service: accounts, stores, orders, approvals, notifications.</li><li>To keep it secure: authentication, fraud and abuse prevention, audit.</li><li>To operate and improve reliability. We do not sell personal data and do not use it for advertising.</li></ul>
<h2>AI assistants</h2><p>If a business connects an AI assistant (for example Claude) to Sedra, the assistant can only perform the operations the business has authorised. Customer emails and phone numbers are masked in what the assistant sees. Sensitive operations (refunds, deletions, price changes) require human approval. The AI provider's own terms apply to what you type into the assistant.</p>
<h2>Where data is stored</h2><p>Core data is stored with Railway in the Netherlands (EU). Websites, media and encrypted backups are served and stored by Cloudflare. Backups are encrypted and kept for 14 days.</p>
<h2>Retention</h2><p>We keep account and business data while the account is active and as required for legal, tax and accounting purposes. When an account is closed we delete or anonymise data that is no longer needed.</p>
<h2>Your rights</h2><p>You can ask to access, correct or delete your personal data, or object to its processing, by contacting <a href="mailto:${CONTACT}">${CONTACT}</a>. Shoppers should contact the store they bought from; we will help the store respond.</p>
<h2>Children</h2><p>Sedra is a business service and is not directed at children under 18.</p>
<h2>Changes</h2><p>We will post changes here and update the date above.</p>
<h2>Contact</h2><p>${CONTACT}</p>`,
  ar: `<h1>سياسة الخصوصية</h1><p class="muted">آخر تحديث: ٢٨ نوفمبر ٢٠٢٦</p>
<p>توضح هذه السياسة البيانات التي تجمعها سيدرا وسبب جمعها وخياراتك. تُدار سيدرا من قبل فولاذ في مملكة البحرين وتتعامل مع البيانات الشخصية وفق قانون حماية البيانات الشخصية البحريني (القانون رقم ٣٠ لسنة ٢٠١٨).</p>
<h2>البيانات التي نجمعها</h2><ul>
<li><b>تسجيل الدخول:</b> عند استخدام تسجيل الدخول عبر Apple أو Google نتلقى معرّف حساب فريداً وبريدك الإلكتروني (أو عنوان الترحيل الخاص من Apple) واسمك إن اخترت مشاركته. لا نتلقى كلمة مرورك ولا نخزنها.</li>
<li><b>بيانات العمل</b> التي تقدمها: اسم العمل ورقم التواصل والسجل التجاري والمنتجات والأسعار والمخزون والإعدادات.</li>
<li><b>الطلبات والعملاء</b> في المتاجر العاملة على سيدرا: الأسماء وبيانات التواصل والتوصيل والمنتجات والمبالغ.</li>
<li><b>المدفوعات:</b> يتولاها مزود الدفع، ولا تتلقى سيدرا أرقام البطاقات الكاملة ولا تخزنها.</li>
<li><b>بيانات الجهاز للإشعارات:</b> رمز إشعارات Apple وإصدار التطبيق لإرسال التنبيهات التي تفعّلها.</li>
<li><b>سجلات النشاط والأمان:</b> تُسجَّل العمليات المنفذة داخل العمل (من الأشخاص أو التكاملات أو المساعدات الذكية) في سجل تدقيق مع إخفاء البيانات الشخصية.</li></ul>
<h2>كيف نستخدمها</h2><ul><li>لتقديم الخدمة: الحسابات والمتاجر والطلبات والموافقات والإشعارات.</li><li>للحماية: التحقق من الهوية ومنع الاحتيال وسجلات التدقيق.</li><li>لا نبيع البيانات الشخصية ولا نستخدمها للإعلانات.</li></ul>
<h2>المساعدات الذكية</h2><p>عند ربط مساعد ذكاء اصطناعي (مثل Claude) بسيدرا، لا يمكنه إلا تنفيذ العمليات المصرّح بها، وتظهر له بيانات العملاء مخفية جزئياً، وتتطلب العمليات الحساسة موافقة بشرية.</p>
<h2>مكان التخزين</h2><p>تُخزن البيانات الأساسية لدى Railway في هولندا (الاتحاد الأوروبي)، وتُقدَّم المواقع والوسائط والنسخ الاحتياطية المشفرة عبر Cloudflare. تُحفظ النسخ الاحتياطية مشفرة لمدة ١٤ يوماً.</p>
<h2>حقوقك</h2><p>يمكنك طلب الاطلاع على بياناتك أو تصحيحها أو حذفها أو الاعتراض على معالجتها عبر <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>
<h2>التواصل</h2><p>${CONTACT}</p>`,
}

const TERMS: Record<Lang, string> = {
  en: `<h1>Terms of Service</h1><p class="muted">Last updated ${UPDATED}</p>
<p>These terms govern use of Sedra, operated by Foulad in the Kingdom of Bahrain. By using the Sedra app or services you agree to them.</p>
<h2>Accounts</h2><p>You sign in with Apple or Google. Access to a business is granted by Sedra (after an application) or by the business owner (by invitation). You are responsible for activity under your account and for the people you invite.</p>
<h2>Sellers and marketplaces</h2><p>Businesses are responsible for their products, prices, descriptions, delivery, taxes, returns and compliance with applicable law. In a marketplace, each vendor is responsible for its own items; the marketplace operator sets commission and rules, which are shown in the app.</p>
<h2>AI assistants</h2><p>You may connect AI assistants to operate your business through Sedra. You are responsible for the credentials you issue to them and the instructions you give. Sensitive operations require human approval in the app.</p>
<h2>Acceptable use</h2><p>No illegal goods or content, fraud, attempts to access other businesses' data, or interference with the service.</p>
<h2>Fees</h2><p>Any fees or commissions are agreed separately or shown in the app before they apply.</p>
<h2>Availability</h2><p>We aim for reliable service but provide it "as is" and may change or suspend features. We are not liable for indirect losses to the extent permitted by law.</p>
<h2>Termination</h2><p>You may stop using Sedra at any time. We may suspend accounts that breach these terms.</p>
<h2>Law</h2><p>These terms are governed by the laws of the Kingdom of Bahrain.</p>
<h2>Contact</h2><p>${CONTACT}</p>`,
  ar: `<h1>شروط الخدمة</h1><p class="muted">آخر تحديث: ٢٨ نوفمبر ٢٠٢٦</p>
<p>تحكم هذه الشروط استخدام سيدرا التي تديرها فولاذ في مملكة البحرين. باستخدامك تطبيق سيدرا أو خدماتها فإنك توافق عليها.</p>
<h2>الحسابات</h2><p>يتم تسجيل الدخول عبر Apple أو Google، ويُمنح الوصول إلى العمل من سيدرا بعد طلب الانضمام أو من صاحب العمل عبر دعوة. أنت مسؤول عن النشاط في حسابك وعن الأشخاص الذين تدعوهم.</p>
<h2>البائعون والأسواق</h2><p>يتحمل كل عمل مسؤولية منتجاته وأسعاره وأوصافه والتوصيل والضرائب والإرجاع والالتزام بالقوانين. وفي السوق يتحمل كل بائع مسؤولية منتجاته، ويحدد مشغل السوق العمولة والقواعد الظاهرة في التطبيق.</p>
<h2>المساعدات الذكية</h2><p>يمكنك ربط مساعدات الذكاء الاصطناعي لإدارة عملك عبر سيدرا، وأنت مسؤول عن الصلاحيات التي تمنحها والتعليمات التي تعطيها. تتطلب العمليات الحساسة موافقة بشرية في التطبيق.</p>
<h2>القانون</h2><p>تخضع هذه الشروط لقوانين مملكة البحرين.</p>
<h2>التواصل</h2><p>${CONTACT}</p>`,
}

const SUPPORT: Record<Lang, string> = {
  en: `<h1>Support</h1><p>For help with the Sedra app, your store or an order, email <a href="mailto:${CONTACT}">${CONTACT}</a>. Shoppers with an order question should contact the store first.</p><p class="muted">Delete your account: email us from the address you sign in with and we will delete your Sedra account and personal data that we are not legally required to keep.</p>`,
  ar: `<h1>الدعم</h1><p>للمساعدة في تطبيق سيدرا أو متجرك أو طلب ما، راسلنا على <a href="mailto:${CONTACT}">${CONTACT}</a>.</p><p class="muted">حذف الحساب: راسلنا من البريد الذي تسجل الدخول به وسنحذف حسابك وبياناتك الشخصية التي لا يلزمنا القانون بالاحتفاظ بها.</p>`,
}

const HOME = {
  en: {
    eyebrow: "Commerce, operated by your AI",
    h1: 'Run your business.<br><span class="soft">Let your AI help.</span>',
    lede: "Sedra powers online stores, marketplaces and vending machines in Bahrain and the GCC. Manage everything from the Sedra app, or ask the AI assistant you already use.",
    cta: "Contact us", cta2: "Privacy",
    head: "One platform, every channel",
    cards: [
      ["Your own store", "A branded storefront in English and Arabic, priced in BHD, with checkout and accounts built in."],
      ["Marketplaces", "Host many sellers in one store. Each vendor sees only its own products, orders and payouts."],
      ["AI-operated", "Connect Claude or any MCP assistant. Sensitive actions always wait for your approval."],
      ["Vending machines", "Machine stock, payments and dispensing confirmations in the same system as your web store."],
    ],
    company: "Sedra", legal: "Legal", help: "Help",
  },
  ar: {
    eyebrow: "تجارة يديرها مساعدك الذكي",
    h1: 'أدِر عملك.<br><span class="soft">ودَع مساعدك الذكي يساعدك.</span>',
    lede: "سيدرا تشغّل المتاجر الإلكترونية والأسواق وآلات البيع الذاتي في البحرين ودول الخليج. أدِر كل شيء من تطبيق سيدرا أو اطلب ذلك من مساعد الذكاء الاصطناعي الذي تستخدمه.",
    cta: "تواصل معنا", cta2: "الخصوصية",
    head: "منصة واحدة لكل القنوات",
    cards: [
      ["متجرك الخاص", "واجهة متجر بعلامتك التجارية بالعربية والإنجليزية وبالدينار البحريني، مع الدفع وحسابات العملاء."],
      ["الأسواق", "استضف عدة بائعين في متجر واحد، ويرى كل بائع منتجاته وطلباته ومستحقاته فقط."],
      ["يديره الذكاء الاصطناعي", "اربط Claude أو أي مساعد يدعم MCP، وتبقى العمليات الحساسة بانتظار موافقتك دائماً."],
      ["آلات البيع الذاتي", "مخزون الآلات والمدفوعات وتأكيدات الصرف في نفس النظام مع متجرك الإلكتروني."],
    ],
    company: "سيدرا", legal: "قانوني", help: "المساعدة",
  },
}

const name = (l: Lang) => (l === "ar" ? "سيدرا" : "Sedra")
const href = (l: Lang, p: string) => (l === "ar" ? `/ar${p === "/" ? "" : p}` : p)
const otherHref = (l: Lang, p: string) => (l === "ar" ? p : `/ar${p === "/" ? "" : p}`)

function head(l: Lang, path: string, title: string) {
  return `<!doctype html><html lang="${l}" dir="${l === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${T[l].tagline}"><meta name="theme-color" content="#ffffff">
<link rel="icon" href="https://media.sedra.one/media/brand/sedra-logo-180.png"><link rel="apple-touch-icon" href="https://media.sedra.one/media/brand/sedra-logo-180.png">
<link rel="alternate" hreflang="en" href="https://sedra.one${path}"><link rel="alternate" hreflang="ar" href="https://sedra.one/ar${path === "/" ? "" : path}">
<link rel="preconnect" href="https://fonts.bunny.net"><link rel="stylesheet" href="${FONTS}"><style>${css}</style></head>`
}

function homePage(l: Lang, draft: boolean) {
  const h = HOME[l], t = T[l]
  return `${head(l, "/", `${name(l)}: ${t.tagline}`)}<body class="${l}"><a class="skip" href="#main">${l === "ar" ? "تخطَّ إلى المحتوى" : "Skip to content"}</a>
<header class="nav"><div class="nav-in"><a class="brand" href="${href(l, "/")}"><img src="${LOGO}" alt="" width="24" height="25">${name(l)}</a>
<nav aria-label="Main"><a href="https://developers.sedra.one">${l === "ar" ? "المطورون" : "Developers"}</a><a href="${href(l, "/privacy")}">${t.nav.privacy}</a><a href="${href(l, "/terms")}">${t.nav.terms}</a><a href="${href(l, "/support")}">${t.nav.support}</a><a class="lang" href="${otherHref(l, "/")}" lang="${l === "ar" ? "en" : "ar"}">${l === "ar" ? "EN" : "ع"}</a></nav></div></header>
${draft ? `<div class="draft">${l === "ar" ? "مسودة للمراجعة: لم تُنشر بعد." : "Draft for review: not published yet."}</div>` : ""}
<main id="main"><section class="hero"><img class="mark" src="${LOGO}" alt="${name(l)}" width="120" height="123"><p class="eyebrow">${h.eyebrow}</p><h1>${h.h1}</h1><p class="lede">${h.lede}</p>
<div class="ctas"><a class="btn" href="mailto:${CONTACT}">${h.cta}</a><a class="btn btn-ghost" href="${href(l, "/privacy")}">${h.cta2}</a></div></section>
<section class="band"><div class="wrap"><div class="section-head"><p class="eyebrow">${name(l)}</p><h2>${h.head}</h2></div>
<ul class="cards">${h.cards.map(([a, b]) => `<li class="card"><h3>${a}</h3><p>${b}</p></li>`).join("")}</ul></div></section></main>
<footer class="foot"><div class="wrap"><div class="foot-grid"><div><a class="brand" href="${href(l, "/")}"><img src="${LOGO}" alt="" width="24" height="25">${name(l)}</a><p class="tagline">${t.tagline}</p></div>
<div><h2>${h.legal}</h2><ul><li><a href="${href(l, "/privacy")}">${t.nav.privacy}</a></li><li><a href="${href(l, "/terms")}">${t.nav.terms}</a></li></ul></div>
<div><h2>${h.help}</h2><ul><li><a href="https://developers.sedra.one">${l === "ar" ? "للمطورين (API و MCP)" : "Developers (API & MCP)"}</a></li><li><a href="${href(l, "/support")}">${t.nav.support}</a></li><li><a href="mailto:${CONTACT}">${CONTACT}</a></li></ul></div></div>
<div class="legal-row"><span>${t.rights}</span><a href="${otherHref(l, "/")}" style="text-decoration:none">${t.nav.lang}</a></div></div></footer></body></html>`
}

/** Legal content: h1 + date line, then one <section> per <h2> (midad.one legal layout). */
function sectionize(html: string) {
  const html2 = html.replace(/<p class="muted">(Last updated[^<]*|آخر تحديث[^<]*)<\/p>/, "<p>$1</p>")
  const parts = html2.split(/(?=<h2>)/)
  const [first, ...rest] = parts
  const m = first.match(/^(<h1>[\s\S]*?<\/h1>(?:<p>[^<]*<\/p>)?)([\s\S]*)$/)
  const intro = m ? `${m[1]}${m[2].trim() ? `<section>${m[2]}</section>` : ""}` : first
  return intro + rest.map((r) => `<section>${r}</section>`).join("")
}

function docPage(l: Lang, path: string, title: string, body: string, draft: boolean) {
  const t = T[l]
  return `${head(l, path, `${title} · ${name(l)}`)}<body class="doc ${l}"><div class="wide"><div class="wide-inner">
<div class="wide-head"><a href="${href(l, "/")}" class="brand"><img src="${LOGO}" alt="" width="36" height="37">${name(l)}</a><a class="pill" href="${otherHref(l, path)}" lang="${l === "ar" ? "en" : "ar"}">${l === "ar" ? "EN" : "ع"}</a></div>
${draft ? `<div class="draft" style="margin:0 0 1rem">${l === "ar" ? "مسودة للمراجعة: لم تُنشر بعد." : "Draft for review: not published yet."}</div>` : ""}
<div class="legal">${sectionize(body)}</div>
<p class="doc-foot"><a href="${href(l, "/")}">${name(l)}</a><a href="${href(l, "/privacy")}">${t.nav.privacy}</a><a href="${href(l, "/terms")}">${t.nav.terms}</a><a href="${href(l, "/support")}">${t.nav.support}</a></p>
</div></div></body></html>`
}


/** Sedra's own top-level pages; every other first segment may be a merchant's free address (sedra.one/<address>). */
const SEDRA_PAGES = new Set(["", "ar", "privacy", "terms", "support", "developers", "health"])

export default {
  async fetch(req: Request, env: { STORES?: { fetch: (r: Request) => Promise<Response> } } = {}): Promise<Response> {
    const url = new URL(req.url)
    if (url.pathname === "/health") return Response.json({ service: "sedra-site", ok: true })
    if (url.pathname === "/robots.txt") return new Response("User-agent: *\nAllow: /\nDisallow: /*/cart\nDisallow: /*/checkout\nDisallow: /*/account\nDisallow: /account\nSitemap: https://sedra.one/sitemap.xml\n", { headers: { "content-type": "text/plain", "cache-control": "public, max-age=3600" } })
    if (url.pathname === "/sitemap.xml") {
      // Sitemap index: Sedra's own pages plus every published merchant website on a sedra.one address.
      const r = await fetch("https://api.sedra.one/sedra/sites/directory").catch(() => null)
      const sites: any[] = r?.ok ? ((await r.json().catch(() => null)) as any)?.sites ?? [] : []
      const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;")
      const xml = `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>https://sedra.one/sitemap-pages.xml</loc></sitemap>${sites.map((s) => `<sitemap><loc>${esc(s.sitemap)}</loc>${s.updated_at ? `<lastmod>${new Date(s.updated_at).toISOString()}</lastmod>` : ""}</sitemap>`).join("")}</sitemapindex>`
      return new Response(xml, { headers: { "content-type": "application/xml", "cache-control": "public, max-age=3600" } })
    }
    if (url.pathname === "/sitemap-pages.xml") {
      const pages = ["", "/ar", "/privacy", "/terms", "/support"]
      return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages.map((p) => `<url><loc>https://sedra.one${p}</loc></url>`).join("")}</urlset>`, { headers: { "content-type": "application/xml", "cache-control": "public, max-age=86400" } })
    }
    if (url.hostname === "www.sedra.one") return Response.redirect(`https://sedra.one${url.pathname}${url.search}`, 301)
    const first = url.pathname.split("/")[1] ?? ""
    if (env.STORES && url.hostname === "sedra.one" && !SEDRA_PAGES.has(first.toLowerCase()) && /^[A-Za-z0-9](?:[A-Za-z0-9-]{1,38}[A-Za-z0-9])$/.test(first)) {
      // Merchant websites (shared Sedra storefront engine, via service binding; no extra hosting).
      return env.STORES.fetch(req)
    }
    const draft = !url.hostname.endsWith("sedra.one")
    let path = url.pathname.replace(/\/$/, "") || "/"
    let lang: Lang = "en"
    if (path === "/ar" || path.startsWith("/ar/")) { lang = "ar"; path = path.slice(3) || "/" }
    const t = T[lang]
    let html: string | null = null
    if (path === "/developers" || path.startsWith("/developers/")) {
      // Developer docs moved to the dedicated portal.
      const target = path === "/developers/api" ? "/reference/agent/" : path === "/developers/mcp" ? "/ai/mcp/" : "/"
      return Response.redirect(`https://developers.sedra.one${target}`, 301)
    } else if (path === "/") html = homePage(lang, draft)
    else if (path === "/privacy") html = docPage(lang, path, t.nav.privacy, PRIVACY[lang], draft)
    else if (path === "/terms") html = docPage(lang, path, t.nav.terms, TERMS[lang], draft)
    else if (path === "/support") html = docPage(lang, path, t.nav.support, SUPPORT[lang], draft)
    if (!html) return new Response("Not found", { status: 404 })
    return new Response(html, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=300",
        "content-security-policy": "default-src 'none'; img-src https://media.sedra.one; style-src 'unsafe-inline' https://fonts.bunny.net; font-src https://fonts.bunny.net; frame-ancestors 'none'; base-uri 'none'",
        "x-content-type-options": "nosniff",
        "referrer-policy": "strict-origin-when-cross-origin",
      },
    })
  },
}
