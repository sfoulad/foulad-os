/**
 * Phone sign-in page at sedra.one/account/signin/phone (owner decision 2026-11-30, ADR 0018): the ONLY storefront
 * page that runs scripts, to obtain reCAPTCHA Enterprise tokens and a Firebase App Check token. Every other page,
 * including every store page and every other account page, keeps `script-src 'none'` (tests in
 * test/phone-signin.test.mjs). Pure, unit-tested.
 *
 * Scripts allowed on that one page: one inline script with a per-response nonce, Google's reCAPTCHA Enterprise loader
 * (https://www.google.com/recaptcha/ and https://www.gstatic.com/recaptcha/) and the Firebase JS SDK pinned to
 * FIREBASE_JS_VERSION (app and app-check compat builds only; no Firebase Auth: Core sends the SMS).
 */
export const FIREBASE_JS_VERSION = "12.0.0"
export const PHONE_SIGNIN_PATH = "/account/signin/phone"
export const FIREBASE_SCRIPTS = [
  `https://www.gstatic.com/firebasejs/${FIREBASE_JS_VERSION}/firebase-app-compat.js`,
  `https://www.gstatic.com/firebasejs/${FIREBASE_JS_VERSION}/firebase-app-check-compat.js`,
]
export const recaptchaScript = (siteKey: string) => `https://www.google.com/recaptcha/enterprise.js?render=${encodeURIComponent(siteKey)}`

/** Only the GET of the phone page gets the script policy (its form posts land on script-free pages). */
export const isPhoneScriptPage = (method: string, path: string) => method === "GET" && path.replace(/\/+$/, "") === PHONE_SIGNIN_PATH

export function newNonce() {
  const b = new Uint8Array(18)
  crypto.getRandomValues(b)
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

/** The Content-Security-Policy of the phone page (exact hosts, nonce for the inline script). */
export function phonePageCsp(nonce: string) {
  return [
    "default-src 'self'",
    "img-src 'self' https: data:",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    `script-src 'nonce-${nonce}' https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/ https://www.gstatic.com/firebasejs/${FIREBASE_JS_VERSION}/`,
    "frame-src https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/",
    // The App Check web SDK (firebase 12.0.0: @firebase/app-check 0.11.0) exchanges tokens at
    // content-firebaseappcheck.googleapis.com; with only firebaseappcheck.googleapis.com the exchange is blocked.
    "connect-src 'self' https://www.google.com/recaptcha/ https://content-firebaseappcheck.googleapis.com",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join("; ")
}

export type PhonePageConfig = { siteKey: string; appCheckKey: string; apiKey: string; appId: string; projectId: string }

/** Public configuration for the page (no secrets: Firebase web config, site keys). Null when anything is missing. */
export function phonePageConfig(env: Record<string, unknown>, coreSiteKey: string | null): PhonePageConfig | null {
  const s = (k: string) => (typeof env[k] === "string" && (env[k] as string).length ? (env[k] as string) : null)
  const cfg = { siteKey: coreSiteKey ?? "", appCheckKey: s("FIREBASE_APP_CHECK_SITE_KEY") ?? "", apiKey: s("FIREBASE_WEB_API_KEY") ?? "", appId: s("FIREBASE_WEB_APP_ID") ?? "", projectId: s("FIREBASE_PROJECT_ID") ?? "" }
  return Object.values(cfg).every(Boolean) ? cfg : null
}

/**
 * The inline script: before the form is posted, two reCAPTCHA Enterprise tokens (action sendVerificationCode for
 * Firebase, action sedra_phone_start for Core's own assessment; a token can be assessed only once) and an App Check
 * token are put into hidden fields. The configuration is read from a JSON data block (not executed).
 */
export const PHONE_PAGE_SCRIPT = `(() => {
  const cfg = JSON.parse(document.getElementById("phone-cfg").textContent);
  firebase.initializeApp({ apiKey: cfg.apiKey, appId: cfg.appId, projectId: cfg.projectId });
  const appCheck = firebase.appCheck();
  appCheck.activate(new firebase.appCheck.ReCaptchaEnterpriseProvider(cfg.appCheckKey), true);
  const form = document.getElementById("phone-form");
  form.addEventListener("submit", async (e) => {
    if (form.dataset.ready === "1") return;
    e.preventDefault();
    form.querySelector("button").disabled = true;
    try {
      await new Promise((r) => grecaptcha.enterprise.ready(r));
      const [t1, t2, ac] = await Promise.all([
        grecaptcha.enterprise.execute(cfg.siteKey, { action: "sendVerificationCode" }),
        grecaptcha.enterprise.execute(cfg.siteKey, { action: "sedra_phone_start" }),
        appCheck.getToken(false),
      ]);
      form.elements.recaptcha_token.value = t1;
      form.elements.assessment_token.value = t2;
      form.elements.app_check.value = ac.token;
      form.dataset.ready = "1";
      form.submit();
    } catch (_) {
      form.querySelector("button").disabled = false;
      document.getElementById("phone-error").hidden = false;
    }
  });
})();`
