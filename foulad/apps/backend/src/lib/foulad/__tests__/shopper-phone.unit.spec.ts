/**
 * Shopper phone sign-in through Core (ADR 0018, lane PH1). No test reaches Firebase: Identity Toolkit, App Check
 * and Firebase token verification are mocked, and the counters use the in-memory store with the Postgres store's
 * semantics (atomicity under real concurrency is proven on Postgres in integration-tests/http/shopper-phone.spec.ts).
 */
const verifyJwt = jest.fn()
jest.mock("../app-auth", () => ({
  verifyJwt: (...a: any[]) => verifyJwt(...a),
  rejectToken: (_p: string, m: string) => Object.assign(new Error(m), { code: "unauthenticated" }),
  verifyApple: jest.fn(),
  verifyGoogle: jest.fn(),
  nonceCommitment: jest.fn(),
}))
const phoneSignIn = jest.fn()
jest.mock("../shopper-phone/identity", () => ({ ...jest.requireActual("../shopper-phone/identity"), phoneSignIn: (...a: any[]) => phoneSignIn(...a) }))

import { ONBOARDING_MODULE } from "../../../modules/onboarding"
import { customerAuthStatus, productionSignInMethods } from "../customer-auth-status"
import { signInWithProviderToken } from "../customer-auth"
import { PHONE_COUNTRIES, defaultPhoneCountry, parseShopperPhone, smsLocale } from "../shopper-phone/countries"
import { memoryCounterStore, setCounterStoreForTests } from "../shopper-phone/counters"
import { setIdentityToolkitTransportForTests } from "../shopper-phone/identity-toolkit"
import { setAppCheckVerifierForTests } from "../shopper-phone/app-check"
import { phoneClientIp, phoneMode, startPhoneSignIn, verifyPhoneSignIn } from "../shopper-phone/flow"
import { PHONE_SMS_DEFAULTS, loadPhoneSmsSettings, setPhoneSmsSnapshotForTests, updatePhoneSmsSettings } from "../shopper-phone/settings"
import { phoneSmsOverview } from "../shopper-phone/admin"
import { requireRecentSignIn } from "../shopper-phone/identity"
import { gatewayIpSignature } from "../client-ip"

/* ---------------------------------------------------------------- fixtures */

const BASE = { NODE_ENV: "production", FIREBASE_PROJECT_ID: "proj", FIREBASE_PROJECT_NUMBER: "123456789", CUSTOMER_PHONE_SIGNIN: "1", FIREBASE_AUTH_SERVER_API_KEY: "server-key" }
const LIVE = { ...BASE, SEDRA_PHONE_PRODUCTION: "1" }
const CAPTCHA = { kind: "enterprise" as const, token: "recaptcha-enterprise-token", client: "web" as const }
const APP_CHECK = `${Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "k" })).toString("base64url")}.${Buffer.from("{}").toString("base64url")}.sig`

/** A container with an in-memory onboarding settings store; no cache or locking module (in-process fallbacks). */
function container(initial: Partial<typeof PHONE_SMS_DEFAULTS> | null = { sms_enabled: true }) {
  const rows: any[] = initial ? [{ id: "oset_1", key: "shopper_phone_sms", value: { value: { ...PHONE_SMS_DEFAULTS, ...initial } } }] : []
  const revisions: any[] = []
  const audits: any[] = []
  const onboarding = {
    listOnboardingSettings: async (f: any) => rows.filter((r) => !f?.key || r.key === f.key),
    createOnboardingSettings: async (d: any) => { const r = { id: `oset_${rows.length + 1}`, ...d }; rows.push(r); return r },
    updateOnboardingSettings: async (d: any) => { Object.assign(rows.find((r) => r.id === d.id), d) },
    createOnboardingSettingRevisions: async (d: any) => { revisions.push(d) },
    listOnboardingSettingRevisions: async () => revisions,
  }
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
  return {
    rows, revisions, audits,
    resolve: (k: string) => {
      if (k === ONBOARDING_MODULE) return onboarding
      if (k === "logger") return logger
      if (k === "foulad_agent_governance") return { createAuditLogs: async (a: any) => { audits.push(a) } }
      throw new Error(`no ${k} in unit tests`)
    },
  }
}

/** Mocked Identity Toolkit: records every call; answers per path. */
function firebase(opts: { send?: (body: any) => { status: number; json: any }; signIn?: (body: any) => { status: number; json: any } } = {}) {
  const calls: { path: string; headers: Record<string, string>; body: any }[] = []
  setIdentityToolkitTransportForTests(async (url, init) => {
    const path = url.split("/v1/")[1].split("?")[0]
    const body = JSON.parse(init.body)
    calls.push({ path, headers: init.headers, body })
    const r = path === "accounts:sendVerificationCode"
      ? (opts.send?.(body) ?? { status: 200, json: { sessionInfo: `session-${calls.length}` } })
      : (opts.signIn?.(body) ?? { status: 200, json: { idToken: `firebase-id-token-${++tokens}`, phoneNumber: "+97336000001" } })
    return { status: r.status, json: async () => r.json }
  })
  return { calls, sends: () => calls.filter((c) => c.path === "accounts:sendVerificationCode") }
}

let seq = 0
let tokens = 0
const ip = () => `198.51.100.${++seq % 250}`
const bh = () => `+9733600${String(1000 + (++seq % 9000)).padStart(4, "0")}`
const start = (c: any, phone: string, env: any = LIVE, extra: any = {}) =>
  startPhoneSignIn(c, { phone, recaptcha: CAPTCHA, locale: "ar", ...extra }, { ip: extra.ip === undefined ? ip() : extra.ip, appCheckHeader: APP_CHECK, env })

beforeEach(() => {
  setCounterStoreForTests(memoryCounterStore())
  setAppCheckVerifierForTests(async () => ({ sub: "1:123456789:web:abc", aud: ["projects/123456789"] }))
  verifyJwt.mockReset()
  phoneSignIn.mockReset()
  firebase()
})
afterAll(() => { setCounterStoreForTests(null); setAppCheckVerifierForTests(null); setIdentityToolkitTransportForTests(null) })

/* ---------------------------------------------------------------- countries and locale */

describe("country allowlist and country selection", () => {
  it("accepts mobile numbers of the six countries, in E.164", () => {
    for (const [raw, iso] of [["+973 3600 0001", "BH"], ["+966 50 123 4567", "SA"], ["+971 50 123 4567", "AE"], ["+965 5012 3456", "KW"], ["+974 3312 3456", "QA"], ["+968 9212 3456", "OM"]] as const) {
      expect(parseShopperPhone(raw)).toMatchObject({ country: iso, test_number: false })
    }
    expect(PHONE_COUNTRIES.map((c) => c.iso2).sort()).toEqual(["AE", "BH", "KW", "OM", "QA", "SA"])
  })
  it("refuses every other country with phone_country_not_supported, before anything is sent", async () => {
    for (const raw of ["+1 650 253 0000", "+44 7911 123456", "+20 100 123 4567", "+91 98765 43210", "+962 7 9012 3456"]) {
      expect(() => parseShopperPhone(raw)).toThrow(expect.objectContaining({ code: "invalid_input", details: expect.objectContaining({ reason: "phone_country_not_supported" }) }))
    }
    const fb = firebase()
    await expect(start(container(), "+447911123456")).rejects.toMatchObject({ details: { reason: "phone_country_not_supported" } })
    expect(fb.calls).toHaveLength(0)
  })
  it("reads a local number with the selected country; refuses invalid and non-mobile numbers", () => {
    expect(parseShopperPhone("36000001", "BH").e164).toBe("+97336000001")
    expect(parseShopperPhone("0501234567", "SA").e164).toBe("+966501234567")
    expect(() => parseShopperPhone("12", "BH")).toThrow(expect.objectContaining({ details: expect.objectContaining({ reason: "invalid_phone" }) }))
    expect(() => parseShopperPhone("+973 1753 0000")).toThrow(expect.objectContaining({ details: expect.objectContaining({ reason: "not_a_mobile_number" }) }))
  })
  it("fictional Firebase test numbers (+1 NXX 555-01XX) are accepted and marked as test numbers", () => {
    expect(parseShopperPhone("+1 202 555 0123")).toEqual({ e164: "+12025550123", country: "US", test_number: true })
  })
  it("preselects the country: explicit, storefront region, device locale, Accept-Language, else Bahrain", () => {
    expect(defaultPhoneCountry({ country: "kw", region: "SA", locale: "ar-AE" })).toBe("KW")
    expect(defaultPhoneCountry({ country: "US", region: "sa" })).toBe("SA")
    expect(defaultPhoneCountry({ locale: "ar-AE" })).toBe("AE")
    expect(defaultPhoneCountry({ acceptLanguage: "en-GB,en;q=0.9,ar-QA;q=0.8" })).toBe("QA")
    expect(defaultPhoneCountry({ locale: "en-US", acceptLanguage: "fr-FR" })).toBe("BH")
  })
  it("SMS language follows the shopper's locale (X-Firebase-Locale)", async () => {
    expect(smsLocale("ar-BH")).toBe("ar")
    expect(smsLocale("en")).toBe("en")
    const fb = firebase()
    await start(container(), bh(), LIVE, { locale: "ar-SA" })
    expect(fb.sends()[0].headers["X-Firebase-Locale"]).toBe("ar")
    await start(container(), bh(), LIVE, { locale: "en-GB" })
    expect(fb.sends()[1].headers["X-Firebase-Locale"]).toBe("en")
  })
})

/* ---------------------------------------------------------------- availability */

describe("availability: off, test_only or production (production SMS off by default)", () => {
  it("ships off: SMS disabled, 10 a day, 300 a month", () => {
    expect(PHONE_SMS_DEFAULTS).toMatchObject({ sms_enabled: false, daily_limit: 10, monthly_limit: 300 })
  })
  it("production needs the owner's flag, the server key, the admin's activation, limits above zero and a closed breaker", () => {
    const on = { sms_enabled: true, daily_limit: 10, monthly_limit: 300 }, closed = { open_until: null }
    expect(phoneMode(LIVE, on, closed)).toEqual({ mode: "production", reasons: [] })
    expect(phoneMode(BASE, on, closed)).toEqual({ mode: "test_only", reasons: ["production_flag_off"] })
    expect(phoneMode(LIVE, { ...on, sms_enabled: false }, closed).reasons).toEqual(["sms_disabled_by_admin"])
    expect(phoneMode(LIVE, { ...on, daily_limit: 0 }, closed).reasons).toEqual(["daily_limit_zero"])
    expect(phoneMode(LIVE, { ...on, monthly_limit: 0 }, closed).reasons).toEqual(["monthly_limit_zero"])
    expect(phoneMode(LIVE, on, { open_until: new Date(Date.now() + 60_000).toISOString() }).reasons).toEqual(["circuit_breaker_open"])
    expect(phoneMode({ ...LIVE, FIREBASE_AUTH_SERVER_API_KEY: "" }, on, closed)).toEqual({ mode: "off", reasons: ["server_key_missing"] })
    expect(phoneMode({ ...LIVE, CUSTOMER_PHONE_SIGNIN: "" }, on, closed).mode).toBe("off")
  })
  it("Core's reported availability (providers, checkout) follows the same rule and fails closed until loaded", () => {
    const on = { loaded_at: Date.now(), sms_enabled: true, daily_limit: 10, monthly_limit: 300, breaker_open_until: null }
    expect(customerAuthStatus(LIVE, null).phone).toMatchObject({ production: false, status: "test_only", reason: "sms_not_activated" })
    expect(customerAuthStatus(LIVE, { ...on, sms_enabled: false }).phone.production).toBe(false)
    expect(customerAuthStatus(LIVE, { ...on, daily_limit: 0 }).phone.production).toBe(false)
    expect(customerAuthStatus(LIVE, { ...on, breaker_open_until: new Date(Date.now() + 60_000).toISOString() }).phone.production).toBe(false)
    expect(customerAuthStatus({ ...LIVE, FIREBASE_AUTH_SERVER_API_KEY: "" }, on).phone.production).toBe(false)
    expect(customerAuthStatus(BASE, on).phone).toMatchObject({ production: false, reason: "test_numbers_only" })
    expect(customerAuthStatus(LIVE, on).phone).toMatchObject({ production: true, status: "production" })
    expect(productionSignInMethods(LIVE, on).phone).toBe(true)
    expect(productionSignInMethods(LIVE, null).phone).toBe(false)
  })
  it("test_only: a real number is refused and nothing is sent; a fictional test number still works", async () => {
    const fb = firebase()
    await expect(start(container({ sms_enabled: false }), bh())).rejects.toMatchObject({ code: "unavailable", details: { reason: "phone_test_only" } })
    await expect(start(container(), bh(), BASE)).rejects.toMatchObject({ details: { reason: "phone_test_only" } })
    expect(fb.calls).toHaveLength(0)
    await expect(start(container({ sms_enabled: false }), "+12025550123")).resolves.toMatchObject({ country: "US" })
    expect(fb.sends()).toHaveLength(1)
  })
  it("off: everything refused", async () => {
    await expect(start(container(), bh(), { ...LIVE, CUSTOMER_PHONE_SIGNIN: "" })).rejects.toMatchObject({ details: { reason: "phone_unavailable" } })
  })
})

/* ---------------------------------------------------------------- limits */

describe("spending controls and abuse limits (nothing is sent once a limit is reached)", () => {
  it("daily limit: the 11th SMS of the day is refused and never reaches Firebase", async () => {
    const c = container({ sms_enabled: true, daily_limit: 10, burst_limit: 100 }), fb = firebase()
    for (let i = 0; i < 10; i++) await start(c, bh())
    await expect(start(c, bh())).rejects.toMatchObject({ code: "unavailable", details: { reason: "sms_daily_limit_reached" } })
    expect(fb.sends()).toHaveLength(10)
  })
  it("monthly limit", async () => {
    const c = container({ sms_enabled: true, daily_limit: 10, monthly_limit: 3, burst_limit: 100 }), fb = firebase()
    for (let i = 0; i < 3; i++) await start(c, bh())
    await expect(start(c, bh())).rejects.toMatchObject({ details: { reason: "sms_monthly_limit_reached" } })
    expect(fb.sends()).toHaveLength(3)
  })
  it("lowering a limit takes effect on the next send (settings read fresh)", async () => {
    const c = container({ sms_enabled: true, burst_limit: 100 })
    await start(c, bh()); await start(c, bh())
    await updatePhoneSmsSettings(c, "admin", { daily_limit: 2 }, "lower")
    await expect(start(c, bh())).rejects.toMatchObject({ details: { reason: "sms_daily_limit_reached" } })
    await updatePhoneSmsSettings(c, "admin", { sms_enabled: false }, "stop")
    await expect(start(c, bh())).rejects.toMatchObject({ details: { reason: "phone_test_only" } })
  })
  it("resend cooldown per number", async () => {
    const c = container(), n = bh()
    await start(c, n)
    await expect(start(c, n)).rejects.toMatchObject({ code: "rate_limited", details: { reason: "resend_cooldown", retry_after_ms: 60_000 } })
  })
  it("per number per hour (several IPs)", async () => {
    const c = container({ sms_enabled: true, per_phone_hour: 2, resend_cooldown_s: 30, burst_limit: 100 }), n = bh()
    const store = memoryCounterStore(); setCounterStoreForTests(store)
    await start(c, n)
    for (const k of store.rows.keys()) if (k.includes(":cool:")) store.rows.delete(k) // cooldown elapsed
    await start(c, n)
    for (const k of store.rows.keys()) if (k.includes(":cool:")) store.rows.delete(k)
    await expect(start(c, n)).rejects.toMatchObject({ details: { reason: "phone_rate_limited" } })
  })
  it("per IP per hour (many numbers from one address)", async () => {
    const c = container({ sms_enabled: true, per_ip_hour: 3, burst_limit: 100 })
    for (let i = 0; i < 3; i++) await start(c, bh(), LIVE, { ip: "203.0.113.9" })
    await expect(start(c, bh(), LIVE, { ip: "203.0.113.9" })).rejects.toMatchObject({ details: { reason: "ip_rate_limited" } })
    await expect(start(c, bh(), LIVE, { ip: "203.0.113.10" })).resolves.toBeTruthy()
  })
  it("per device per day", async () => {
    const c = container({ sms_enabled: true, per_device_day: 2, burst_limit: 100 })
    for (let i = 0; i < 2; i++) await start(c, bh(), LIVE, { device_id: "device-123456" })
    await expect(start(c, bh(), LIVE, { device_id: "device-123456" })).rejects.toMatchObject({ details: { reason: "device_rate_limited" } })
  })
  it("circuit breaker: a burst pauses ALL sending and reports phone as not production until a platform admin resets it", async () => {
    const c = container({ sms_enabled: true, burst_limit: 3, daily_limit: 100, monthly_limit: 300 }), fb = firebase()
    for (let i = 0; i < 3; i++) await start(c, bh())
    await expect(start(c, bh())).rejects.toMatchObject({ details: { reason: "phone_sms_paused" } })
    expect(fb.sends()).toHaveLength(3)
    const { breaker } = await loadPhoneSmsSettings(c)
    expect(Date.parse(breaker.open_until!)).toBeGreaterThan(Date.now())
    expect(customerAuthStatus(LIVE).phone.production).toBe(false) // the snapshot was refreshed by the load
    await expect(start(c, bh())).rejects.toMatchObject({ details: { reason: "phone_sms_paused" } })
    expect(fb.sends()).toHaveLength(3)
  })
  it("a request Firebase refuses outright (no SMS) gives the spending budget back", async () => {
    const c = container({ sms_enabled: true, daily_limit: 1, burst_limit: 100 })
    firebase({ send: () => ({ status: 400, json: { error: { message: "CAPTCHA_CHECK_FAILED" } } }) })
    await expect(start(c, bh())).rejects.toMatchObject({ details: { reason: "captcha_failed" } })
    firebase()
    await expect(start(c, bh())).resolves.toBeTruthy() // the budget of 1 was not consumed by the refused request
  })
  it("an unknown provider failure keeps the budget spent (the SMS may have gone out)", async () => {
    const c = container({ sms_enabled: true, daily_limit: 1, burst_limit: 100 })
    firebase({ send: () => ({ status: 503, json: {} }) })
    await expect(start(c, bh())).rejects.toMatchObject({ details: { reason: "provider_error" } })
    firebase()
    await expect(start(c, bh())).rejects.toMatchObject({ details: { reason: "sms_daily_limit_reached" } })
  })
  it("a limit of 0 sends nothing", async () => {
    const fb = firebase()
    await expect(start(container({ sms_enabled: true, daily_limit: 0 }), bh())).rejects.toMatchObject({ details: { reason: "phone_test_only" } })
    expect(fb.calls).toHaveLength(0)
  })
})

/* ---------------------------------------------------------------- App Check, reCAPTCHA, client IP */

describe("App Check, reCAPTCHA and the client IP", () => {
  it("App Check is required in production: no token, nothing sent", async () => {
    const fb = firebase()
    await expect(startPhoneSignIn(container(), { phone: bh(), recaptcha: CAPTCHA }, { ip: ip(), env: LIVE })).rejects.toMatchObject({ details: { reason: "app_check_required" } })
    expect(fb.calls).toHaveLength(0)
  })
  it("an invalid App Check token is refused; the verifier pins issuer and audience to the project number", async () => {
    const seen: any[] = []
    setAppCheckVerifierForTests(async (_t, jwks, opts) => { seen.push({ jwks, opts }); throw new Error("bad signature") })
    await expect(start(container(), bh())).rejects.toMatchObject({ details: { reason: "app_check_invalid" } })
    expect(seen[0]).toEqual({ jwks: "https://firebaseappcheck.googleapis.com/v1/jwks", opts: { issuer: "https://firebaseappcheck.googleapis.com/123456789", audience: "projects/123456789" } })
  })
  it("Core forwards the App Check token and the reCAPTCHA Enterprise token to Firebase, with its own key", async () => {
    const fb = firebase()
    await start(container(), "+97336000777")
    expect(fb.sends()[0]).toMatchObject({
      headers: { "X-Firebase-AppCheck": APP_CHECK },
      body: { phoneNumber: "+97336000777", captchaResponse: CAPTCHA.token, clientType: "CLIENT_TYPE_WEB", recaptchaVersion: "RECAPTCHA_ENTERPRISE" },
    })
  })
  it("client IP: a signed storefront forward is trusted; a bare cf-worker request is not attributed", () => {
    const secret = "s".repeat(40), ts = String(Math.floor(Date.now() / 1000))
    const signed = { headers: { "cf-worker": "sedra.one", "x-sedra-client-ip": "203.0.113.7", "x-sedra-client-ip-ts": ts, "x-sedra-client-ip-sig": gatewayIpSignature(secret, "203.0.113.7", ts), "x-forwarded-for": "104.16.0.1" } }
    expect(phoneClientIp(signed, { SEDRA_STOREFRONT_IP_SECRET: secret })).toBe("203.0.113.7")
    expect(phoneClientIp(signed, { SEDRA_STOREFRONT_IP_SECRET: "t".repeat(40) })).toBeNull()
    expect(phoneClientIp({ headers: { "cf-worker": "x", "x-sedra-client-ip": "203.0.113.7", "x-forwarded-for": "104.16.0.1" } }, {})).toBeNull()
    expect(phoneClientIp({ headers: { "x-forwarded-for": "203.0.113.8" } }, {})).toBe("203.0.113.8")
  })
  it("without an attributable IP the per-IP limits are skipped and the others still apply", async () => {
    const c = container({ sms_enabled: true, per_ip_hour: 1, daily_limit: 3, burst_limit: 100 })
    for (let i = 0; i < 3; i++) await start(c, bh(), LIVE, { ip: null })
    await expect(start(c, bh(), LIVE, { ip: null })).rejects.toMatchObject({ details: { reason: "sms_daily_limit_reached" } })
  })
})

/* ---------------------------------------------------------------- verify */

describe("verify: attempts, expiry and the identity check", () => {
  const goodToken = () => verifyJwt.mockResolvedValue({ sub: "fb-uid-1", phone_number: "+97336000001", auth_time: Math.floor(Date.now() / 1000), firebase: { sign_in_provider: "phone" } })
  // verifyFirebasePhone (customer-auth.ts) reads its configuration from process.env.
  const keep = { ...process.env }
  beforeEach(() => { Object.assign(process.env, LIVE); phoneSignIn.mockResolvedValue({ token: "t", token_type: "Bearer", customer_id: "cus_1", outcome: "signed_in" }) })
  afterEach(() => { process.env = { ...keep } })

  it("signs in with the right code; the verification is single-use", async () => {
    const c = container(); goodToken()
    const { verification_id } = await start(c, "+97336000001")
    await expect(verifyPhoneSignIn(c, { verification_id, code: "123456" }, { env: LIVE })).resolves.toMatchObject({ customer_id: "cus_1", provider: "phone" })
    expect(phoneSignIn.mock.calls[0][1]).toMatchObject({ e164: "+97336000001", firebase_uid: "fb-uid-1", test_number: false, production: true })
    await expect(verifyPhoneSignIn(c, { verification_id, code: "123456" }, { env: LIVE })).rejects.toMatchObject({ details: { reason: "code_expired" } })
  })
  it("5 attempts per code, then the code is gone", async () => {
    const c = container()
    firebase({ signIn: () => ({ status: 400, json: { error: { message: "INVALID_CODE" } } }) })
    const { verification_id } = await start(c, "+97336000002")
    for (let i = 0; i < 5; i++) await expect(verifyPhoneSignIn(c, { verification_id, code: "000000" }, { env: LIVE })).rejects.toMatchObject({ details: { reason: "invalid_code", attempts_left: 4 - i } })
    await expect(verifyPhoneSignIn(c, { verification_id, code: "000000" }, { env: LIVE })).rejects.toMatchObject({ details: { reason: "too_many_attempts" } })
    await expect(verifyPhoneSignIn(c, { verification_id, code: "000000" }, { env: LIVE })).rejects.toMatchObject({ details: { reason: "code_expired" } })
  })
  it("wrong codes per number per day, across verifications", async () => {
    const c = container({ sms_enabled: true, verify_failures_per_phone_day: 2, resend_cooldown_s: 30, burst_limit: 100 })
    const store = memoryCounterStore(); setCounterStoreForTests(store)
    firebase({ signIn: () => ({ status: 400, json: { error: { message: "INVALID_CODE" } } }) })
    const a = await start(c, "+97336000003")
    await expect(verifyPhoneSignIn(c, { verification_id: a.verification_id, code: "000000" }, { env: LIVE })).rejects.toMatchObject({ details: { reason: "invalid_code" } })
    await expect(verifyPhoneSignIn(c, { verification_id: a.verification_id, code: "000001" }, { env: LIVE })).rejects.toMatchObject({ details: { reason: "invalid_code" } })
    for (const k of store.rows.keys()) if (k.includes(":cool:")) store.rows.delete(k)
    const b = await start(c, "+97336000003")
    await expect(verifyPhoneSignIn(c, { verification_id: b.verification_id, code: "000002" }, { env: LIVE })).rejects.toMatchObject({ details: { reason: "too_many_attempts" } })
  })
  it("refuses a Firebase token for another number", async () => {
    const c = container(); goodToken()
    const { verification_id } = await start(c, "+97336000004")
    await expect(verifyPhoneSignIn(c, { verification_id, code: "123456" }, { env: LIVE })).rejects.toMatchObject({ details: { reason: "phone_mismatch" } })
    expect(phoneSignIn).not.toHaveBeenCalled()
  })
  it("after phone_reassignment_check the same verification answers the person's choice without a new SMS", async () => {
    const c = container(), fb = firebase(); goodToken()
    const { verification_id } = await start(c, "+97336000001")
    phoneSignIn.mockRejectedValueOnce(Object.assign(new Error("check"), { details: { reason: "phone_reassignment_check" } }))
    await expect(verifyPhoneSignIn(c, { verification_id, code: "123456" }, { env: LIVE })).rejects.toMatchObject({ details: { reason: "phone_reassignment_check" } })
    await expect(verifyPhoneSignIn(c, { verification_id, choice: "new_account" }, { env: LIVE })).resolves.toMatchObject({ customer_id: "cus_1" })
    expect(phoneSignIn.mock.calls[1][2]).toMatchObject({ choice: "new_account" })
    expect(fb.sends()).toHaveLength(1)
    expect(fb.calls.filter((x) => x.path === "accounts:signInWithPhoneNumber")).toHaveLength(1)
  })
  it("a real-number verification started in production is refused if SMS was turned off meanwhile", async () => {
    const c = container(); goodToken()
    const { verification_id } = await start(c, "+97336000001")
    await updatePhoneSmsSettings(c, "admin", { sms_enabled: false }, "stop")
    await expect(verifyPhoneSignIn(c, { verification_id, code: "123456" }, { env: LIVE })).rejects.toMatchObject({ details: { reason: "phone_test_only" } })
  })
})

/* ---------------------------------------------------------------- bypass and linking preconditions */

describe("no bypass of Core's limits", () => {
  it("a Firebase token for a REAL number obtained directly from Firebase is never accepted", async () => {
    const keep = { ...process.env }
    try {
      Object.assign(process.env, LIVE)
      verifyJwt.mockResolvedValue({ sub: "fb-direct", phone_number: "+97336009999", auth_time: Math.floor(Date.now() / 1000), firebase: { sign_in_provider: "phone" } })
      await expect(signInWithProviderToken(container() as any, "phone", "direct-token-aaaaaaaaaaaa")).rejects.toMatchObject({ code: "conflict", details: { reason: "phone_flow_required" } })
      expect(phoneSignIn).not.toHaveBeenCalled()
    } finally { process.env = keep }
  })
  it("a test-number token (no SMS) still signs in for QA, recorded as a test number", async () => {
    const keep = { ...process.env }
    try {
      Object.assign(process.env, LIVE)
      phoneSignIn.mockResolvedValue({ token: "t", token_type: "Bearer", customer_id: "cus_qa" })
      verifyJwt.mockResolvedValue({ sub: "fb-test", phone_number: "+12025550123", auth_time: Math.floor(Date.now() / 1000), firebase: { sign_in_provider: "phone" } })
      await expect(signInWithProviderToken(container() as any, "phone", "test-token-aaaaaaaaaaaaa")).resolves.toMatchObject({ customer_id: "cus_qa", provider: "phone" })
      expect(phoneSignIn.mock.calls[0][1]).toMatchObject({ e164: "+12025550123", test_number: true, production: false })
    } finally { process.env = keep }
  })
  it("linking needs a recent sign-in (auth_time within 10 minutes)", () => {
    const tok = (authTime?: number) => `Bearer ${Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")}.${Buffer.from(JSON.stringify(authTime ? { auth_time: authTime } : {})).toString("base64url")}.s`
    expect(() => requireRecentSignIn(tok(Math.floor(Date.now() / 1000) - 60))).not.toThrow()
    expect(() => requireRecentSignIn(tok(Math.floor(Date.now() / 1000) - 3600))).toThrow(expect.objectContaining({ details: expect.objectContaining({ reason: "recent_auth_required" }) }))
    expect(() => requireRecentSignIn(tok())).toThrow(expect.objectContaining({ code: "forbidden" }))
  })
})

/* ---------------------------------------------------------------- admin view */

describe("platform-admin view", () => {
  it("usage per country with an ESTIMATED cost from the verified prices", async () => {
    const c = container({ sms_enabled: true, burst_limit: 100 })
    await start(c, "+97336000011"); await start(c, "+966501234567"); await start(c, "+966501234568")
    const o: any = await phoneSmsOverview(c, LIVE)
    expect(o.availability).toEqual({ status: "production", production: true, reasons: [] })
    expect(o.usage.day).toMatchObject({ sent: 3, limit: 10 })
    expect(o.usage.day.by_country.find((r: any) => r.country === "SA")).toEqual({ country: "SA", sent: 2, price_usd: 0.18, estimated_cost_usd: 0.36 })
    expect(o.estimated_cost).toMatchObject({ label: "estimate", currency: "USD", day_gross_usd: 0.4, prices_source: "https://cloud.google.com/identity-platform/pricing" })
  })
  it("settings are validated and every change is recorded", async () => {
    const c = container(null)
    await expect(updatePhoneSmsSettings(c, "admin", { daily_limit: 20, monthly_limit: 10 }, "x")).rejects.toMatchObject({ details: { reason: "daily_above_monthly" } })
    await expect(updatePhoneSmsSettings(c, "admin", { daily_limit: -1 } as any, "x")).rejects.toMatchObject({ code: "invalid_input" })
    await updatePhoneSmsSettings(c, "admin_1", { sms_enabled: true }, "owner approved")
    expect(c.revisions).toEqual([expect.objectContaining({ key: "shopper_phone_sms", changed_by: "admin_1", reason: "owner approved", previous: { value: null } })])
  })
})

afterEach(() => setPhoneSmsSnapshotForTests(null))
