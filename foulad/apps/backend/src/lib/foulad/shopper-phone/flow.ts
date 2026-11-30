import crypto from "crypto"
import { FouladError } from "../errors"
import { kvDel, kvGet, kvSet } from "../onboarding/kv"
import { isTestPhoneNumber, verifyFirebasePhone } from "../customer-auth"
import { attributableClientIp, verifiedGatewayIp } from "../client-ip"
import { appCheckRequired, checkAppCheck } from "./app-check"
import { PHONE_COUNTRIES, parseShopperPhone, phoneCountry, smsLocale } from "./countries"
import { counters, endOfUtcDay, endOfUtcMonth, hashKey, inSeconds, utcDay, utcMonth, type Reservation } from "./counters"
import { DEFINITELY_NOT_SENT, ProviderRefusal, sendVerificationCode, serverKeyConfigured, signInWithPhoneNumber, type Captcha } from "./identity-toolkit"
import { phoneSignIn, type Choice } from "./identity"
import { breakerOpen, loadPhoneSmsSettings, openBreaker, type Breaker, type PhoneSmsSettings } from "./settings"

/**
 * Shopper phone sign-in through Core (ADR 0018). Core checks everything, then asks Firebase to send the SMS:
 *
 *   POST /sedra/customer/auth/phone/start  { phone, country?, locale?, recaptcha, device_id? }  (+ X-Firebase-AppCheck)
 *   POST /sedra/customer/auth/phone/verify { verification_id, code } | { verification_id, choice } [, link]
 *
 * Order of checks on start (nothing is sent unless all pass): availability (off / test_only / production), number
 * and country allowlist, App Check, then ONE atomic reservation of every limit (daily and monthly spending budget,
 * per number per hour and day, per IP per hour and day, per device per day, the resend cooldown and the 10-minute
 * burst that trips the circuit breaker). Firebase's sessionInfo stays on the server; the client gets an opaque
 * verification id.
 */
type C = any
type Env = Record<string, string | undefined>
export type PhoneMode = "off" | "test_only" | "production"
const TTL_S = 600
const TEST_DAILY_CAP = 50
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex")
const pvKey = (id: string) => `sedra:cust:phone:pv:${sha(id)}`

/**
 * True availability. off: not configured (phone flag, project id or server key missing). test_only: only fictional
 * Firebase test numbers (+1 NXX 555-01XX), which never receive an SMS. production: real numbers in the six
 * countries; needs SEDRA_PHONE_PRODUCTION=1 AND the platform admin's activation with limits above zero AND a closed
 * circuit breaker.
 */
export function phoneMode(env: Env, s: Pick<PhoneSmsSettings, "sms_enabled" | "daily_limit" | "monthly_limit">, b: Pick<Breaker, "open_until">): { mode: PhoneMode; reasons: string[] } {
  const reasons: string[] = []
  if (!env.FIREBASE_PROJECT_ID || env.CUSTOMER_PHONE_SIGNIN !== "1") reasons.push("phone_sign_in_not_configured")
  if (!serverKeyConfigured(env)) reasons.push("server_key_missing")
  if (reasons.length) return { mode: "off", reasons }
  if (env.SEDRA_PHONE_PRODUCTION !== "1") reasons.push("production_flag_off")
  if (!s.sms_enabled) reasons.push("sms_disabled_by_admin")
  if (s.daily_limit <= 0) reasons.push("daily_limit_zero")
  if (s.monthly_limit <= 0) reasons.push("monthly_limit_zero")
  if (breakerOpen(b as Breaker)) reasons.push("circuit_breaker_open")
  return { mode: reasons.length ? "test_only" : "production", reasons }
}

export async function currentPhoneMode(c: C, env: Env = process.env) {
  const { settings, breaker } = await loadPhoneSmsSettings(c)
  return { ...phoneMode(env, settings, breaker), settings, breaker }
}

const unavailable = (reason: string, message = "Phone sign-in is temporarily unavailable. Use another sign-in method.") => new FouladError("unavailable", message, { reason })
const limited = (reason: string, message: string, retryMs: number) => new FouladError("rate_limited", message, { reason, retry_after_ms: retryMs })

export type StartInput = { phone: string; country?: string | null; locale?: string | null; recaptcha: Captcha; device_id?: string | null }
/**
 * The shopper's IP for per-IP limits, or null when Core cannot know it. Trusted only when it really identifies the
 * person: an IP forwarded by the storefront Worker and signed with SEDRA_STOREFRONT_IP_SECRET (same headers and
 * HMAC as the MCP gateway's signed IP, client-ip.ts), the MCP gateway's own signed IP, or a direct client
 * (attributableClientIp). A Worker request without a valid signature is null: per-IP limits are then skipped
 * (shared egress address), and the per-number, per-device and global limits still apply. A bare `cf-worker` header
 * is never trusted to carry a client IP.
 */
export function phoneClientIp(req: { headers: Record<string, any>; ip?: string; socket?: any }, env: Env = process.env): string | null {
  const storefront = env.SEDRA_STOREFRONT_IP_SECRET ? verifiedGatewayIp(req.headers, env.SEDRA_STOREFRONT_IP_SECRET) : null
  return storefront ?? attributableClientIp(req as any, env)
}

export type StartContext = { ip: string | null; appCheckHeader?: string | string[]; env?: Env }

export async function startPhoneSignIn(c: C, input: StartInput, ctx: StartContext) {
  const env = ctx.env ?? process.env
  const { mode, settings, breaker } = await currentPhoneMode(c, env)
  if (mode === "off") throw unavailable("phone_unavailable", "Phone sign-in is not available")
  const parsed = parseShopperPhone(input.phone, input.country)
  const phone = { ...parsed, test_number: parsed.test_number || isTestPhoneNumber(parsed.e164, env) }
  if (mode === "test_only" && !phone.test_number) {
    // Real numbers only once production SMS is activated; until then nothing is ever sent to a real number.
    if (breakerOpen(breaker)) throw unavailable("phone_sms_paused")
    throw unavailable("phone_test_only", "Phone sign-in is not available yet. Use another sign-in method.")
  }
  const appCheck = await checkAppCheck(ctx.appCheckHeader, env)

  const now = new Date()
  const p = hashKey(`p:${phone.e164}`), ip = ctx.ip ? hashKey(`ip:${ctx.ip}`) : null
  // App Check proves the app, not the device, so the per-device limit keys on the client's device id when sent.
  const dev = input.device_id ? hashKey(`d:${input.device_id}`) : null
  const scope = mode === "production" ? "s" : "t"
  const items: Reservation[] = [
    { key: `${scope}:cool:${p}`, limit: 1, windowEnd: inSeconds(settings.resend_cooldown_s) },
    { key: `${scope}:p:${p}:h`, limit: settings.per_phone_hour, windowEnd: inSeconds(3600) },
    { key: `${scope}:p:${p}:d:${utcDay(now)}`, limit: settings.per_phone_day, windowEnd: endOfUtcDay(now) },
  ]
  if (ip) items.push(
    { key: `${scope}:ip:${ip}:h`, limit: settings.per_ip_hour, windowEnd: inSeconds(3600) },
    { key: `${scope}:ip:${ip}:d:${utcDay(now)}`, limit: settings.per_ip_day, windowEnd: endOfUtcDay(now) },
  )
  if (dev) items.push({ key: `${scope}:dev:${dev}:d:${utcDay(now)}`, limit: settings.per_device_day, windowEnd: endOfUtcDay(now) })
  // Spending budgets and usage, all in the same atomic reservation.
  const spend = mode === "production"
    ? [
        { key: `g:d:${utcDay(now)}`, limit: settings.daily_limit, windowEnd: endOfUtcDay(now) },
        { key: `g:m:${utcMonth(now)}`, limit: settings.monthly_limit, windowEnd: endOfUtcMonth(now) },
        { key: "g:burst", limit: settings.burst_limit, windowEnd: inSeconds(600) },
        { key: `c:${phone.country}:d:${utcDay(now)}`, limit: null, windowEnd: inSeconds(40 * 86_400) },
        { key: `c:${phone.country}:m:${utcMonth(now)}`, limit: null, windowEnd: inSeconds(400 * 86_400) },
      ]
    : [{ key: `t:g:d:${utcDay(now)}`, limit: TEST_DAILY_CAP, windowEnd: endOfUtcDay(now) }]
  const r = await counters().reserve(c, [...items, ...spend])
  if (!r.ok) {
    const k = r.key
    if (k === "g:burst") {
      await openBreaker(c, settings.breaker_minutes, `more than ${settings.burst_limit} SMS within 10 minutes`)
      throw unavailable("phone_sms_paused")
    }
    if (k.startsWith("g:d:") || k.startsWith("t:g:d:")) throw unavailable("sms_daily_limit_reached")
    if (k.startsWith("g:m:")) throw unavailable("sms_monthly_limit_reached")
    if (k.includes(":cool:")) throw limited("resend_cooldown", "Wait a moment before asking for another code", settings.resend_cooldown_s * 1000)
    if (k.includes(":p:")) throw limited("phone_rate_limited", "Too many codes for this number. Try again later.", k.endsWith(":h") ? 3600_000 : 86_400_000)
    if (k.includes(":ip:")) throw limited("ip_rate_limited", "Too many codes requested from this network. Try again later.", k.endsWith(":h") ? 3600_000 : 86_400_000)
    throw limited("device_rate_limited", "Too many codes requested from this device. Try again tomorrow.", 86_400_000)
  }
  if (Math.random() < 0.02) counters().prune(c).catch(() => undefined)

  let sessionInfo: string
  try {
    sessionInfo = (await sendVerificationCode({ phone: phone.e164, captcha: input.recaptcha, locale: smsLocale(input.locale), appCheckToken: appCheck.token }, env)).sessionInfo
  } catch (e) {
    if (e instanceof ProviderRefusal && DEFINITELY_NOT_SENT.has(e.provider_code)) {
      // Firebase refused the request, so no SMS: give the spending budget back (abuse counters stay).
      await counters().refund(c, spend.map((s) => s.key)).catch(() => undefined)
      throw mapSendRefusal(e.provider_code)
    }
    throw unavailable("provider_error", "The code could not be sent. Try again later or use another sign-in method.")
  }
  const id = `pv_${crypto.randomBytes(18).toString("base64url")}`
  await kvSet(c, pvKey(id), { e164: phone.e164, country: phone.country, test_number: phone.test_number, sessionInfo, created_at: Date.now(), verified: null }, TTL_S)
  return { verification_id: id, phone_masked: `${"*".repeat(Math.max(0, phone.e164.length - 4))}${phone.e164.slice(-4)}`, country: phone.country, expires_in: TTL_S, resend_after_s: settings.resend_cooldown_s, code_length: 6 }
}

function mapSendRefusal(code: string) {
  if (code === "INVALID_PHONE_NUMBER" || code === "MISSING_PHONE_NUMBER") return new FouladError("invalid_input", "Enter a valid mobile number", { reason: "invalid_phone" })
  if (code.includes("RECAPTCHA") || code === "CAPTCHA_CHECK_FAILED" || code === "INVALID_APP_CREDENTIAL") return new FouladError("unauthenticated", "We could not confirm you are not a robot. Try again.", { reason: "captcha_failed" })
  if (code === "TOO_MANY_ATTEMPTS_TRY_LATER" || code === "QUOTA_EXCEEDED") return limited("provider_rate_limited", "Too many codes. Try again later.", 3600_000)
  // OPERATION_NOT_ALLOWED: phone sign-in disabled in Firebase, or the SMS region policy refuses the number.
  return unavailable("phone_unavailable", "Phone sign-in is not available")
}

export type VerifyInput = { verification_id: string; code?: string | null; choice?: Choice | null }
export type VerifyContext = { linkTo?: string | null; appCheckHeader?: string | string[]; env?: Env }

export async function verifyPhoneSignIn(c: C, input: VerifyInput, ctx: VerifyContext) {
  const env = ctx.env ?? process.env
  const { mode, settings } = await currentPhoneMode(c, env)
  if (mode === "off") throw unavailable("phone_unavailable", "Phone sign-in is not available")
  const key = pvKey(String(input.verification_id ?? ""))
  const pv = await kvGet(c, key)
  if (!pv) throw new FouladError("unauthenticated", "The code expired. Ask for a new one.", { reason: "code_expired" })
  if (mode === "test_only" && !pv.test_number) throw unavailable("phone_test_only", "Phone sign-in is not available yet. Use another sign-in method.")

  let proof = pv.verified as { firebase_uid: string } | null
  if (!proof) {
    const code = String(input.code ?? "")
    if (!/^\d{6}$/.test(code)) throw new FouladError("invalid_input", "Enter the 6-digit code", { reason: "invalid_code_format" })
    const ph = hashKey(`p:${pv.e164}`)
    const failKey = `f:${ph}:d:${utcDay()}`
    const fails = (await counters().read(c, [failKey]))[failKey] ?? 0
    if (fails >= settings.verify_failures_per_phone_day) throw new FouladError("unauthenticated", "Too many wrong codes for this number today. Try again tomorrow.", { reason: "too_many_attempts" })
    const att = await counters().reserve(c, [{ key: `a:${sha(String(input.verification_id))}`, limit: settings.verify_attempts, windowEnd: inSeconds(TTL_S) }])
    if (!att.ok) { await kvDel(c, key); throw new FouladError("unauthenticated", "Too many attempts. Ask for a new code.", { reason: "too_many_attempts" }) }
    let idToken: string
    try {
      idToken = (await signInWithPhoneNumber(pv.sessionInfo, code, null, env)).idToken
    } catch (e) {
      if (e instanceof ProviderRefusal && e.provider_code === "INVALID_CODE") {
        await counters().reserve(c, [{ key: failKey, limit: null, windowEnd: endOfUtcDay() }])
        const used = (await counters().read(c, [`a:${sha(String(input.verification_id))}`]))[`a:${sha(String(input.verification_id))}`] ?? settings.verify_attempts
        throw new FouladError("unauthenticated", "That code is not right", { reason: "invalid_code", attempts_left: Math.max(0, settings.verify_attempts - used) })
      }
      if (e instanceof ProviderRefusal && (e.provider_code === "SESSION_EXPIRED" || e.provider_code === "INVALID_SESSION_INFO" || e.provider_code === "MISSING_CODE")) {
        await kvDel(c, key)
        throw new FouladError("unauthenticated", "The code expired. Ask for a new one.", { reason: "code_expired" })
      }
      throw unavailable("provider_error", "The code could not be checked. Try again later.")
    }
    // Defence in depth: the token Firebase returned is verified like any phone token (signature, project, recent
    // confirmation, one-time use), and must be for the number Core sent the code to.
    const verified = await verifyFirebasePhone(idToken, c)
    if (verified.phone !== pv.e164) throw new FouladError("unauthenticated", "The verification does not match this number", { reason: "phone_mismatch" })
    proof = { firebase_uid: verified.subject }
    await kvSet(c, key, { ...pv, verified: proof }, Math.max(1, Math.ceil((pv.created_at + TTL_S * 1000 - Date.now()) / 1000)))
  }

  try {
    const out = await phoneSignIn(c, { e164: pv.e164, country: pv.country, firebase_uid: proof.firebase_uid, test_number: !!pv.test_number || isTestPhoneNumber(pv.e164, env), production: mode === "production" }, { linkTo: ctx.linkTo ?? null, choice: input.choice ?? null, recycleAfterDays: settings.recycle_after_days })
    await kvDel(c, key)
    return { ...out, provider: "phone" }
  } catch (e: any) {
    // Waiting for the person's choice: the verification stays valid (no new SMS) until it expires.
    if (!["phone_reassignment_check", "phone_step_up_required", "phone_race"].includes(e?.details?.reason)) await kvDel(c, key)
    throw e
  }
}

/** Public configuration for the phone field (no internal reasons, no limits). */
export async function phoneConfig(c: C, hints: { country: string }, env: Env = process.env) {
  const { mode, settings } = await currentPhoneMode(c, env)
  return {
    status: mode,
    countries: PHONE_COUNTRIES.map(({ iso2, dial_code, name }) => ({ iso2, dial_code, name })),
    default_country: phoneCountry(hints.country)?.iso2 ?? "BH",
    code_length: 6,
    resend_after_s: settings.resend_cooldown_s,
    recaptcha: { version: "enterprise" as const, site_key: env.SEDRA_PHONE_RECAPTCHA_SITE_KEY || null, action: "sendVerificationCode" },
    app_check: { required: appCheckRequired(env), header: "X-Firebase-AppCheck" },
  }
}
