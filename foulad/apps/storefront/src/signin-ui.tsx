/**
 * Premium mobile-first sign-in (D15 slice 5, owner decisions 2026-12-02), English and Arabic. Only rendered with customer
 * authentication v2 on (Core announces it); with it off the earlier pages are untouched.
 * Standard: skills v1.14.0 commerce experience (one short step, return to the same cart, errors in plain words, RTL, no dark patterns).
 * - Mobile number first; Apple and Google as equal alternatives; no email, no password, no guest entry.
 * - International numbers: a country selector that opens on the merchant's country; the number is typed in its national form or with +.
 * - The code field is `autocomplete="one-time-code"` (iOS/Android keyboard suggestions) with `inputmode="numeric"`; WebOTP and the resend
 *   countdown come from the one nonce script of the code page (phone-signin.ts).
 * - Errors are mapped from Core's reason codes to translated sentences; Core's English text is never shown.
 * - Nothing here loads a tracker or a third-party script: the phone entry page loads only what Firebase App Check and reCAPTCHA need
 *   (ADR 0018), the code page nothing at all.
 */
import type { FC } from "hono/jsx"
import { raw } from "hono/html"
import type { Locale } from "./i18n"

export const V2_EN = {
  title: "Sign in to continue", subtitle: "Use your mobile number. We will text you a one-time code.",
  phone_title: "Mobile number", country: "Country", number: "Mobile number", number_hint: "International numbers are welcome. Choose the country, then type your number.",
  send_code: "Send code", or_with: "or continue with", phone_continue: "Continue with mobile number", guest_or: "or check out as a guest", apple: "Continue with Apple", google: "Continue with Google",
  cart_kept: "Your cart is saved. You will come back to it right after you sign in.",
  code_title: "Enter the code", code_sent: "We sent a 6-digit code by text message to", wrong_number: "Wrong number?", code_label: "6-digit code", confirm: "Confirm",
  resend_wait: "Send a new code in {n} s", resend_now: "Send a new code", new_account: "Start a new account with this number",
  new_account_note: "This number has not been used for a while. To protect the previous owner, you can start a new account with it.",
  terms_note: "By continuing you agree to the", terms: "Terms", privacy: "Privacy",
  security_note: "We only use your number to sign you in and protect your account.",
  e_wrong_code: "That code is not right. Check it and try again.", e_expired: "The code expired. Send a new one.", e_attempts: "Too many wrong codes. Send a new code.",
  e_rate: "Too many requests. Please wait a little and try again.", e_phone_rate: "Too many codes were sent to this number. Please try again later.",
  e_unavailable: "Signing in is not available right now. Please try again in a moment.", e_invalid_phone: "Check the number. It does not look like a mobile number.",
  e_country: "Mobile numbers from this country cannot be used yet. Choose another country or sign in with Apple or Google.",
  e_captcha: "We could not confirm that you are not a robot. Please try again.", e_sms_limit: "Sign-in codes are paused for now. Please try again later or use Apple or Google.",
  e_not_mobile: "Use a mobile number that can receive text messages.", e_generic: "We could not sign you in. Please try again.",
  no_methods: "Signing in is not available right now. Please try again later.",
  // Claiming an earlier account (D15 slice 4)
  claim_title: "Claim your earlier account", claim_help: "Had an account with an email address and a password, or earlier orders? Prove the old account and we will connect it to your sign-in. Your orders and history stay.",
  claim_email: "Email of the earlier account", claim_password: "Password of the earlier account", claim_code: "Code we emailed you", claim_submit: "Connect my earlier account",
  claim_send_code: "Email me a code instead", claim_sent: "If an account uses that email, we sent a code to it.", claim_done: "Your earlier account is connected. Your orders are here.",
  e_claim_proof: "We could not verify that account. Check the details and try again.", e_claim_support: "This account already has orders of its own, so it cannot be connected automatically. Contact support.",
  e_claim_method: "The earlier account already has a sign-in method of this kind.", e_claim_recent: "For your security, sign in again, then connect the account within 10 minutes.", e_claim_na: "Connecting an earlier account is not available.", e_claim_locked: "Too many attempts for this account. Try again tomorrow.", e_claim_unproven: "That account's email was never verified, so an emailed code cannot connect it. Use its password, or contact support.",
  // Final confirmation (D15 criterion 8)
  confirm_title: "Review and confirm", confirm_total: "Total to pay", confirm_note: "This is the total we checked just now: prices, discounts, tax, delivery and stock.",
  changed_title: "Your order changed", changed_action: "Review the new total, then confirm again. You have not been charged.", out_of_stock: "Some items are no longer available in the quantity you chose. Update your cart.",
}
export const V2_AR: typeof V2_EN = {
  title: "سجّل الدخول للمتابعة", subtitle: "استخدم رقم هاتفك المحمول. سنرسل إليك رمزًا لمرة واحدة في رسالة نصية.",
  phone_title: "رقم الهاتف المحمول", country: "الدولة", number: "رقم الهاتف المحمول", number_hint: "الأرقام الدولية مرحّب بها. اختر الدولة ثم اكتب رقمك.",
  send_code: "أرسل الرمز", or_with: "أو تابع باستخدام", phone_continue: "المتابعة برقم الهاتف المحمول", guest_or: "أو أكمل الطلب كضيف", apple: "المتابعة باستخدام Apple", google: "المتابعة باستخدام Google",
  cart_kept: "سلتك محفوظة. ستعود إليها مباشرة بعد تسجيل الدخول.",
  code_title: "أدخل الرمز", code_sent: "أرسلنا رمزًا من 6 أرقام في رسالة نصية إلى", wrong_number: "الرقم غير صحيح؟", code_label: "الرمز المكوّن من 6 أرقام", confirm: "تأكيد",
  resend_wait: "أرسل رمزًا جديدًا بعد {n} ثانية", resend_now: "أرسل رمزًا جديدًا", new_account: "ابدأ حسابًا جديدًا بهذا الرقم",
  new_account_note: "لم يُستخدم هذا الرقم منذ مدة. لحماية المالك السابق، يمكنك بدء حساب جديد به.",
  terms_note: "بالمتابعة فإنك توافق على", terms: "الشروط", privacy: "الخصوصية",
  security_note: "نستخدم رقمك فقط لتسجيل دخولك وحماية حسابك.",
  e_wrong_code: "الرمز غير صحيح. تحقق منه وحاول مرة أخرى.", e_expired: "انتهت صلاحية الرمز. أرسل رمزًا جديدًا.", e_attempts: "محاولات خاطئة كثيرة. أرسل رمزًا جديدًا.",
  e_rate: "طلبات كثيرة. يرجى الانتظار قليلًا ثم المحاولة مرة أخرى.", e_phone_rate: "أُرسلت رموز كثيرة إلى هذا الرقم. يرجى المحاولة لاحقًا.",
  e_unavailable: "تسجيل الدخول غير متاح الآن. يرجى المحاولة بعد قليل.", e_invalid_phone: "تحقق من الرقم. لا يبدو أنه رقم هاتف محمول.",
  e_country: "لا يمكن استخدام أرقام هذه الدولة بعد. اختر دولة أخرى أو سجّل الدخول بحساب Apple أو Google.",
  e_captcha: "تعذّر التأكد من أنك لست روبوتًا. يرجى المحاولة مرة أخرى.", e_sms_limit: "إرسال رموز الدخول متوقف مؤقتًا. حاول لاحقًا أو استخدم Apple أو Google.",
  e_not_mobile: "استخدم رقم هاتف محمول يستقبل الرسائل النصية.", e_generic: "تعذّر تسجيل دخولك. يرجى المحاولة مرة أخرى.",
  no_methods: "تسجيل الدخول غير متاح الآن. يرجى المحاولة لاحقًا.",
  claim_title: "استعد حسابك السابق", claim_help: "هل كان لديك حساب ببريد إلكتروني وكلمة مرور، أو طلبات سابقة؟ أثبت ملكيتك للحساب القديم وسنربطه بطريقة دخولك. تبقى طلباتك وسجلك كما هي.",
  claim_email: "البريد الإلكتروني للحساب السابق", claim_password: "كلمة مرور الحساب السابق", claim_code: "الرمز الذي أرسلناه إلى بريدك", claim_submit: "اربط حسابي السابق",
  claim_send_code: "أرسل إليّ رمزًا بالبريد بدلًا من ذلك", claim_sent: "إذا كان هناك حساب بهذا البريد، فقد أرسلنا إليه رمزًا.", claim_done: "تم ربط حسابك السابق. طلباتك هنا.",
  e_claim_proof: "تعذّر التحقق من ذلك الحساب. تحقق من البيانات وحاول مرة أخرى.", e_claim_support: "لهذا الحساب طلبات خاصة به، لذلك لا يمكن ربطه تلقائيًا. تواصل مع الدعم.",
  e_claim_method: "الحساب السابق لديه بالفعل طريقة دخول من هذا النوع.", e_claim_recent: "لحمايتك، سجّل الدخول مرة أخرى ثم اربط الحساب خلال 10 دقائق.", e_claim_na: "ربط حساب سابق غير متاح.", e_claim_locked: "محاولات كثيرة لهذا الحساب. حاول مرة أخرى غدًا.", e_claim_unproven: "لم يُتحقق من البريد الإلكتروني لذلك الحساب، لذا لا يمكن ربطه برمز بريدي. استخدم كلمة مروره أو تواصل مع الدعم.",
  confirm_title: "راجع طلبك وأكّده", confirm_total: "المبلغ المطلوب دفعه", confirm_note: "هذا هو الإجمالي الذي تحققنا منه الآن: الأسعار والخصومات والضريبة والتوصيل والمخزون.",
  changed_title: "تغيّر طلبك", changed_action: "راجع الإجمالي الجديد ثم أكّد مرة أخرى. لم يتم خصم أي مبلغ منك.", out_of_stock: "بعض المنتجات لم تعد متوفرة بالكمية التي اخترتها. حدّث سلتك.",
}
export const v2Text = (l: Locale | string) => (l === "ar" ? V2_AR : V2_EN)
export type V2T = typeof V2_EN

/** Core's reason code (details.reason, or its status) to the key of a translated sentence. Unknown reasons get the generic one. */
export const PHONE_ERROR_KEYS: Record<string, keyof V2T> = {
  invalid_code: "e_wrong_code", code_expired: "e_expired", too_many_attempts: "e_attempts", locked_out: "e_attempts", rate_limited: "e_rate", ip_rate_limited: "e_rate",
  phone_rate_limited: "e_phone_rate", resend_cooldown: "e_rate", provider_rate_limited: "e_rate", invalid_phone: "e_invalid_phone", not_a_mobile_number: "e_not_mobile",
  phone_country_not_supported: "e_country", captcha_failed: "e_captcha", sms_daily_limit_reached: "e_sms_limit", sms_monthly_limit_reached: "e_sms_limit", phone_sms_paused: "e_sms_limit",
  phone_unavailable: "e_unavailable", phone_test_only: "e_unavailable", provider_error: "e_unavailable", invalid_code_format: "e_wrong_code", attempts_exhausted: "e_attempts",
  test_number_not_configured: "e_invalid_phone",
}
export const CLAIM_ERROR_KEYS: Record<string, keyof V2T> = {
  claim_proof_failed: "e_claim_proof", claim_locked: "e_claim_locked", claim_email_unproven: "e_claim_unproven", too_many_attempts: "e_claim_locked", claim_needs_support: "e_claim_support", claim_method_conflict: "e_claim_method", recent_auth_required: "e_claim_recent", claim_not_available: "e_claim_na", rate_limited: "e_rate",
}
export const errorKey = (reason: string | null | undefined, map: Record<string, keyof V2T> = PHONE_ERROR_KEYS): keyof V2T => (reason && Object.hasOwn(map, reason) ? map[reason] : "e_generic")
/** The sentence for an error reason, in the shopper's language. */
export const v2Error = (l: Locale | string, reason: string | null | undefined, map?: Record<string, keyof V2T>) => v2Text(l)[errorKey(reason, map)] as string

/** Only values the code page may show: the enum travels in the query string, never Core's text. */
export const ERROR_CODES = ["wrong_code", "expired", "attempts", "rate", "unavailable", "choice", "generic"] as const
export type CodeError = (typeof ERROR_CODES)[number]
export const codeErrorOf = (reason: string | null | undefined): CodeError => {
  const k = reason ? PHONE_ERROR_KEYS[reason] : undefined
  return k === "e_wrong_code" ? "wrong_code" : k === "e_expired" ? "expired" : k === "e_attempts" ? "attempts" : k === "e_rate" || k === "e_phone_rate" ? "rate" : k === "e_unavailable" || k === "e_sms_limit" ? "unavailable" : "generic"
}
export const CODE_ERROR_TEXT: Record<CodeError, keyof V2T> = { wrong_code: "e_wrong_code", expired: "e_expired", attempts: "e_attempts", rate: "e_rate", unavailable: "e_unavailable", choice: "new_account_note", generic: "e_generic" }

/** Cooldown left before a new code may be asked for, from the moment the last one was sent (seconds). */
export const resendLeft = (sentAtMs: number, cooldownS: number, nowMs = Date.now()) => Math.max(0, Math.ceil(cooldownS - (nowMs - sentAtMs) / 1000))
export const arDigits = (s: string) => s.replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)])

/* ------------------------------------------------------------------ styles */

export const SIGNIN_CSS = `
.si{max-width:440px;margin:24px auto 48px;padding:0 16px}
.si-card{padding:28px 22px;border:1px solid var(--line);border-radius:calc(var(--radius) + 6px);background:var(--surface);box-shadow:0 10px 30px color-mix(in srgb,#000 6%,transparent)}
.si h1{margin:0 0 6px;font-size:26px;line-height:1.25}.si .lead{margin:0 0 20px;color:var(--muted);font-size:16px;line-height:1.6}
.si label{display:block;margin:14px 0 6px;font-weight:600;font-size:15px}
.si input,.si select{width:100%;box-sizing:border-box;min-height:52px;padding:12px 14px;font-size:17px;border:1.5px solid var(--line);border-radius:14px;background:var(--bg,#fff);color:inherit}
.si input:focus-visible,.si select:focus-visible,.si .btn:focus-visible,.si a:focus-visible{outline:3px solid color-mix(in srgb,var(--primary,#0b5fff) 55%,transparent);outline-offset:2px}
.si .row{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:10px}.si .row>div>label{margin-top:0}
.si .btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;box-sizing:border-box;min-height:52px;margin-top:18px;border-radius:14px;font-size:17px;font-weight:700}
.si .btn.alt{margin-top:10px;background:var(--surface);color:inherit;border:1.5px solid var(--line)}.si .btn.apple{background:#000;color:#fff;border-color:#000}
.si .hint{margin:8px 0 0;font-size:14px;color:var(--muted);line-height:1.5}.si .alert{margin:0 0 16px}
.si .or{display:flex;align-items:center;gap:12px;margin:22px 0 6px;color:var(--muted);font-size:14px}.si .or::before,.si .or::after{content:"";flex:1;height:1px;background:var(--line)}
.si .fine{margin:20px 0 0;font-size:13px;color:var(--muted);line-height:1.6;text-align:center}
.si input.otp{letter-spacing:.5em;text-align:center;font-size:28px;font-variant-numeric:tabular-nums;padding-inline-start:calc(14px + .5em)}
.si .num{direction:ltr;unicode-bidi:isolate;display:inline-block}
.si .center{text-align:center;margin:16px 0 0;font-size:15px}.si .linkbtn{background:none;border:0;padding:12px;color:inherit;text-decoration:underline;font:inherit;cursor:pointer;min-height:44px}
.si .kept{display:flex;gap:8px;align-items:flex-start;margin:0 0 16px;padding:10px 12px;border-radius:12px;background:color-mix(in srgb,#12b76a 10%,transparent);font-size:14px;line-height:1.5}
@media (max-width:420px){.si{margin-top:12px;padding:0 12px}.si-card{padding:22px 16px}.si .row{grid-template-columns:1fr}}
@media (prefers-reduced-motion:no-preference){.si .btn{transition:transform .08s}.si .btn:active{transform:scale(.99)}}
`

/* ------------------------------------------------------------------ components */

export type Country = { iso2: string; dial_code: string; name?: Record<string, string> }
const qs = (next?: string) => (next ? `?next=${encodeURIComponent(next)}` : "")

/** Alternative methods (Apple, Google) as equal-weight buttons, shown under the phone form or alone when phone is not offered. */
export const AltMethods: FC<{ t: V2T; apple?: string; google?: string; showOr?: boolean }> = ({ t, apple, google, showOr }) => (
  <>
    {(apple || google) && showOr ? <div class="or" role="separator">{t.or_with}</div> : null}
    {apple ? <a class="btn alt apple" href={apple}>{t.apple}</a> : null}
    {google ? <a class="btn alt" href={google}>{t.google}</a> : null}
  </>
)

const Legal: FC<{ t: V2T; terms: string; privacy: string }> = ({ t, terms, privacy }) => (
  <p class="fine">{t.terms_note} <a href={terms}>{t.terms}</a> · <a href={privacy}>{t.privacy}</a><br />{t.security_note}</p>
)

/** The mobile number step: country (opens on the merchant's), number, send. `scripts` hosts are loaded by the page, not here. */
export const PhoneEntry: FC<{ t: V2T; locale: Locale | string; countries: Country[]; defaultCountry: string; action: string; next?: string; error?: string | null; phone?: string; country?: string; apple?: string; google?: string; cartKept?: boolean; terms: string; privacy: string }> = (p) => (
  <div class="si"><div class="si-card">
    <h1>{p.t.title}</h1>
    <p class="lead">{p.t.subtitle}</p>
    {p.cartKept ? <p class="kept" role="status"><span aria-hidden="true">✓</span><span>{p.t.cart_kept}</span></p> : null}
    <div class="alert" id="phone-error" role="alert" hidden>{p.t.e_captcha}</div>
    {p.error ? <div class="alert" role="alert">{p.error}</div> : null}
    <form id="phone-form" method="post" action={p.action} class="stack" novalidate={false}>
      {p.next ? <input type="hidden" name="next" value={p.next} /> : null}
      <input type="hidden" name="recaptcha_token" value="" /><input type="hidden" name="assessment_token" value="" /><input type="hidden" name="app_check" value="" />
      <div class="row">
        <div><label for="ct">{p.t.country}</label>
          <select id="ct" name="country" autocomplete="country">{p.countries.map((x) => <option value={x.iso2} selected={x.iso2 === (p.country ?? p.defaultCountry)}>{x.iso2} {x.dial_code} · {x.name?.[p.locale as string] ?? x.iso2}</option>)}</select></div>
        <div><label for="ph">{p.t.number}</label>
          <input id="ph" name="phone" type="tel" inputmode="tel" autocomplete="tel-national" required dir="ltr" value={p.phone ?? ""} placeholder="3600 1234" /></div>
      </div>
      <p class="hint">{p.t.number_hint}</p>
      <button class="btn" type="submit">{p.t.send_code}</button>
    </form>
    <AltMethods t={p.t} apple={p.apple} google={p.google} showOr />
    <Legal t={p.t} terms={p.terms} privacy={p.privacy} />
  </div></div>
)

/** Apple and Google only (phone not offered, or the store's script-free page that hands phone to the central account). */
export const MethodsOnly: FC<{ t: V2T; phoneHref?: string; apple?: string; google?: string; error?: string | null; cartKept?: boolean; terms: string; privacy: string }> = (p) => (
  <div class="si"><div class="si-card">
    <h1>{p.t.title}</h1>
    <p class="lead">{p.t.subtitle}</p>
    {p.cartKept ? <p class="kept" role="status"><span aria-hidden="true">✓</span><span>{p.t.cart_kept}</span></p> : null}
    {p.error ? <div class="alert" role="alert">{p.error}</div> : null}
    {p.phoneHref ? <a class="btn" href={p.phoneHref}>{p.t.phone_title}</a> : null}
    {!p.phoneHref && !p.apple && !p.google ? <p class="hint">{p.t.no_methods}</p> : null}
    <AltMethods t={p.t} apple={p.apple} google={p.google} showOr={!!p.phoneHref} />
    <Legal t={p.t} terms={p.terms} privacy={p.privacy} />
  </div></div>
)

/**
 * The Sedra sign-in standard at checkout (owner, 2026-12-03): the same three methods on every storefront, marketplace,
 * custom domain and theme, in this order: mobile number with a one-time code, Google, Apple. Only methods Core reports as
 * live for this cart are shown (never a button that cannot work). `guest`: the cart's checkout policy allows guests, so the
 * guest form follows under an "or" separator; otherwise nothing else is offered.
 */
export const CheckoutSignIn: FC<{ t: V2T; methods: { phone?: boolean; google?: boolean; apple?: boolean }; next: string; guest: boolean }> = ({ t, methods, next, guest }) => {
  const q = `?next=${encodeURIComponent(next)}`
  return (
    <div class="si co-signin" id="co-signin"><div class="si-card">
      <h2>{t.title}</h2>
      <p class="kept" role="status"><span aria-hidden="true">✓</span><span>{t.cart_kept}</span></p>
      {methods.phone ? <a class="btn" data-method="phone" href={`/account/via/phone${q}`}>{t.phone_continue}</a> : null}
      {methods.google ? <a class="btn alt" data-method="google" href={`/account/via/google${q}`}>{t.google}</a> : null}
      {methods.apple ? <a class="btn alt apple" data-method="apple" href={`/account/via/apple${q}`}>{t.apple}</a> : null}
      {guest ? <div class="or" role="separator">{t.guest_or}</div> : null}
    </div></div>
  )
}

/** The code step. Server-rendered state (masked number, cooldown left); the one nonce script only counts down and offers WebOTP. */
export const CodeEntry: FC<{ t: V2T; locale: Locale | string; action: string; masked: string; left: number; resendHref: string; wrongHref: string; next?: string; error?: CodeError | null; choice?: boolean }> = (p) => {
  const ar = p.locale === "ar"
  const n = (v: number) => (ar ? arDigits(String(v)) : String(v))
  return (
    <div class="si"><div class="si-card" id="code-root" data-resend={String(p.left)} data-lang={ar ? "ar" : "en"}>
      <h1>{p.t.code_title}</h1>
      {p.error && p.error !== "choice" ? <div class="alert" role="alert">{p.t[CODE_ERROR_TEXT[p.error]] as string}</div> : null}
      <form method="post" action={p.action} class="stack">
        {p.next ? <input type="hidden" name="next" value={p.next} /> : null}
        {p.choice ? (
          <>
            <p class="lead">{p.t.new_account_note}</p>
            <input type="hidden" name="choice" value="new_account" />
            <button class="btn" type="submit">{p.t.new_account}</button>
          </>
        ) : (
          <>
            <p class="lead">{p.t.code_sent} <strong class="num" dir="ltr">{p.masked}</strong></p>
            <label for="code">{p.t.code_label}</label>
            <input class="otp" id="code" name="code" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="one-time-code" maxlength={6} minlength={6} required autofocus dir="ltr" />
            <button class="btn" type="submit">{p.t.confirm}</button>
          </>
        )}
      </form>
      <p class="center">
        <span id="resend-text" data-wait={p.t.resend_wait} hidden={p.left <= 0}>{p.t.resend_wait.replace("{n}", n(p.left))}</span>
        <a id="resend-link" href={p.resendHref} hidden={p.left > 0}>{p.t.resend_now}</a>
      </p>
      <p class="center"><a href={p.wrongHref}>{p.t.wrong_number}</a></p>
    </div></div>
  )
}

export const signinStyle = () => <style>{raw(SIGNIN_CSS)}</style>
export { qs }
