import { FouladError } from "../errors"

/**
 * Server-side calls to Firebase Authentication (Identity Toolkit REST API v1) for shopper phone sign-in. Core sends
 * the SMS itself, after its own limits, so the shopper's browser or app never calls Firebase directly:
 * - accounts:sendVerificationCode https://cloud.google.com/identity-platform/docs/reference/rest/v1/accounts/sendVerificationCode
 *   (SMS language from the X-Firebase-Locale header; one of a reCAPTCHA token, a reCAPTCHA Enterprise
 *   `captchaResponse` with clientType and recaptchaVersion, an iOS receipt or a Play Integrity token is required);
 * - accounts:signInWithPhoneNumber https://cloud.google.com/identity-platform/docs/reference/rest/v1/accounts/signInWithPhoneNumber
 *
 * The API key is FIREBASE_AUTH_SERVER_API_KEY: a key that only Core holds (a secret), restricted to the Identity
 * Toolkit API. The public web key does not need the Identity Toolkit API once every phone flow goes through Core
 * (owner checklist), which is the hard stop against clients sending SMS around Core's limits.
 *
 * The client's App Check token is forwarded in X-Firebase-AppCheck so Firebase's App Check enforcement for
 * Authentication applies to Core's calls as well.
 */
type Env = Record<string, string | undefined>
export type Captcha = { kind: "enterprise"; token: string; client: "web" | "ios" | "android" } | { kind: "v2"; token: string }
export type SendInput = { phone: string; captcha: Captcha; locale: "en" | "ar"; appCheckToken: string | null }
export type Transport = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number; json: () => Promise<any> }>

const BASE = "https://identitytoolkit.googleapis.com/v1"
let transport: Transport = async (url, init) => {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) })
  return { status: r.status, json: () => r.json().catch(() => ({})) }
}
/** Tests only: no test may reach Firebase. */
export function setIdentityToolkitTransportForTests(t: Transport | null) {
  transport = t ?? (async () => { throw new Error("identity toolkit transport not set") })
}

export const serverKeyConfigured = (env: Env = process.env) => !!env.FIREBASE_AUTH_SERVER_API_KEY

/** Identity Toolkit's error message ("INVALID_CODE", "INVALID_PHONE_NUMBER : Invalid format.") as a code. */
export const providerError = (body: any) => String(body?.error?.message ?? "").split(/[\s:]/)[0] || "UNKNOWN"

/**
 * Whether Firebase certainly did NOT send an SMS for this error (a definite refusal of the request). Only then is
 * the spending budget given back; on timeouts, 5xx and unknown errors the SMS is assumed sent.
 */
export const DEFINITELY_NOT_SENT = new Set([
  "INVALID_PHONE_NUMBER", "MISSING_PHONE_NUMBER", "CAPTCHA_CHECK_FAILED", "MISSING_RECAPTCHA_TOKEN", "INVALID_RECAPTCHA_TOKEN",
  "INVALID_RECAPTCHA_ACTION", "MISSING_RECAPTCHA_VERSION", "INVALID_RECAPTCHA_VERSION", "INVALID_APP_CREDENTIAL",
  "OPERATION_NOT_ALLOWED", "TOO_MANY_ATTEMPTS_TRY_LATER", "QUOTA_EXCEEDED",
])

function call(path: string, body: unknown, headers: Record<string, string>, env: Env) {
  const key = env.FIREBASE_AUTH_SERVER_API_KEY
  if (!key) throw new FouladError("unavailable", "Phone sign-in is not configured", { reason: "phone_unavailable" })
  return transport(`${BASE}/${path}?key=${encodeURIComponent(key)}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) })
}

export class ProviderRefusal extends Error {
  constructor(public provider_code: string, public http_status: number) { super(provider_code) }
}

export async function sendVerificationCode(i: SendInput, env: Env = process.env): Promise<{ sessionInfo: string }> {
  const body: Record<string, unknown> = { phoneNumber: i.phone }
  if (i.captcha.kind === "enterprise") {
    body.captchaResponse = i.captcha.token
    body.clientType = { web: "CLIENT_TYPE_WEB", ios: "CLIENT_TYPE_IOS", android: "CLIENT_TYPE_ANDROID" }[i.captcha.client]
    body.recaptchaVersion = "RECAPTCHA_ENTERPRISE"
  } else body.recaptchaToken = i.captcha.token
  const headers: Record<string, string> = { "X-Firebase-Locale": i.locale }
  if (i.appCheckToken) headers["X-Firebase-AppCheck"] = i.appCheckToken
  const r = await call("accounts:sendVerificationCode", body, headers, env)
  const json = await r.json()
  if (r.status >= 200 && r.status < 300 && typeof json?.sessionInfo === "string") return { sessionInfo: json.sessionInfo }
  throw new ProviderRefusal(providerError(json), r.status)
}

export async function signInWithPhoneNumber(sessionInfo: string, code: string, appCheckToken: string | null, env: Env = process.env): Promise<{ idToken: string; phoneNumber: string | null }> {
  const headers: Record<string, string> = {}
  if (appCheckToken) headers["X-Firebase-AppCheck"] = appCheckToken
  const r = await call("accounts:signInWithPhoneNumber", { sessionInfo, code }, headers, env)
  const json = await r.json()
  if (r.status >= 200 && r.status < 300 && typeof json?.idToken === "string") return { idToken: json.idToken, phoneNumber: json.phoneNumber ?? null }
  throw new ProviderRefusal(providerError(json), r.status)
}
