/**
 * sedra.one public site: home, privacy policy, terms, support. Bilingual (EN / سيدرا AR).
 * Static, no cookies, no scripts, no tracking.
 */
const LOGO = "https://media.sedra.one/media/brand/sedra-icon-final-512.png"
const UPDATED = "28 November 2026"
const CONTACT = "privacy@sedra.one" // TODO(owner): confirm a monitored contact address before publishing

type Lang = "en" | "ar"

const css = `:root{--bg:#fff;--fg:#111;--muted:#5f6368;--line:#e6e6e6;--accent:#111}
@media (prefers-color-scheme:dark){:root{--bg:#0e0f10;--fg:#f2f2f2;--muted:#a3a7ad;--line:#26282b;--accent:#f2f2f2}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI","IBM Plex Sans Arabic",Tahoma,sans-serif}
.wrap{max-width:760px;margin:0 auto;padding:0 20px}header{display:flex;align-items:center;justify-content:space-between;padding:20px 0;border-bottom:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:10px;text-decoration:none;color:var(--fg);font-weight:700;font-size:20px}.brand img{width:40px;height:40px;border-radius:9px}
nav a{color:var(--muted);text-decoration:none;margin-inline-start:16px;font-size:15px}nav a:hover{color:var(--fg)}
main{padding:40px 0 60px}h1{font-size:clamp(28px,5vw,40px);line-height:1.2;margin:0 0 12px}h2{font-size:20px;margin:32px 0 8px}p,li{color:var(--fg)}.muted{color:var(--muted)}
.hero{text-align:center;padding:48px 0 24px}.hero img{width:128px;height:128px;border-radius:28px;box-shadow:0 8px 30px rgba(0,0,0,.12)}
.draft{border:1px dashed #c58b00;background:rgba(197,139,0,.08);padding:10px 14px;border-radius:8px;font-size:14px;margin-bottom:24px}
footer{border-top:1px solid var(--line);padding:20px 0 40px;color:var(--muted);font-size:14px}a{color:var(--accent)}`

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

function page(lang: Lang, path: string, body: string, draft: boolean) {
  const t = T[lang]
  const other = lang === "en" ? "ar" : "en"
  const href = (p: string) => (lang === "ar" ? `/ar${p === "/" ? "" : p}` : p)
  const otherHref = other === "ar" ? `/ar${path === "/" ? "" : path}` : path
  return `<!doctype html><html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${lang === "ar" ? "سيدرا" : "Sedra"}</title><meta name="description" content="${t.tagline}"><link rel="icon" href="https://media.sedra.one/media/brand/sedra-logo-180.png"><link rel="apple-touch-icon" href="https://media.sedra.one/media/brand/sedra-logo-180.png">
<link rel="alternate" hreflang="en" href="https://sedra.one${path}"><link rel="alternate" hreflang="ar" href="https://sedra.one/ar${path === "/" ? "" : path}"><style>${css}</style></head>
<body><div class="wrap"><header><a class="brand" href="${href("/")}"><img src="${LOGO}" alt="">${lang === "ar" ? "سيدرا" : "Sedra"}</a>
<nav><a href="${href("/privacy")}">${t.nav.privacy}</a><a href="${href("/terms")}">${t.nav.terms}</a><a href="${href("/support")}">${t.nav.support}</a><a href="${otherHref}" lang="${other}">${t.nav.lang}</a></nav></header>
<main>${draft ? `<div class="draft">${lang === "ar" ? "مسودة للمراجعة: لم تُنشر بعد." : "Draft for review: not published yet."}</div>` : ""}${body}</main>
<footer>${t.rights}</footer></div></body></html>`
}

export default {
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url)
    if (url.pathname === "/health") return Response.json({ service: "sedra-site", ok: true })
    const draft = !url.hostname.endsWith("sedra.one")
    let path = url.pathname.replace(/\/$/, "") || "/"
    let lang: Lang = "en"
    if (path === "/ar" || path.startsWith("/ar/")) { lang = "ar"; path = path.slice(3) || "/" }
    const t = T[lang]
    const body =
      path === "/" ? `<section class="hero"><img src="${LOGO}" alt="${lang === "ar" ? "سيدرا" : "Sedra"}" width="128" height="128"><h1>${lang === "ar" ? "سيدرا" : "Sedra"}</h1><p style="font-size:20px">${t.tagline}</p><p class="muted">${t.intro}</p></section>`
      : path === "/privacy" ? PRIVACY[lang]
      : path === "/terms" ? TERMS[lang]
      : path === "/support" ? SUPPORT[lang]
      : null
    if (body === null) return new Response("Not found", { status: 404 })
    return new Response(page(lang, path, body, draft), {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=300",
        "content-security-policy": "default-src 'none'; img-src https://media.sedra.one; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        "x-content-type-options": "nosniff",
        "referrer-policy": "strict-origin-when-cross-origin",
      },
    })
  },
}
