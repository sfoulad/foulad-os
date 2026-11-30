/**
 * Shopper authentication readiness (lane AP1):
 * - customerAuthStatus: Core's authoritative per-method availability (`available` vs `production`);
 * - email-code abuse limits (per address, failures across codes, deployment budget; test codes exempt);
 * - Firebase phone sign-in tokens: recent SMS confirmation and one-time use.
 */
const verifyJwt = jest.fn()
jest.mock("../app-auth", () => ({
  verifyJwt: (...a: any[]) => verifyJwt(...a),
  rejectToken: (_p: string, m: string) => Object.assign(new Error(m), { code: "unauthenticated" }),
  verifyApple: jest.fn(),
  verifyGoogle: jest.fn(),
  nonceCommitment: jest.fn(),
}))
import { customerAuthStatus, productionSignInMethods } from "../customer-auth-status"
import { EMAIL_CODE_LIMITS, emailCodeSendAllowed, emailCodeVerifyAllowed, recordEmailCodeFailure } from "../email-code-limits"
import { consumeEmailCode, customerProviders, startEmailSignIn, verifyFirebasePhone } from "../customer-auth"

const LOCAL = { NODE_ENV: "test" }
const PROD = { NODE_ENV: "production" }
const GOOGLE = { CUSTOMER_GOOGLE_CLIENT_ID: "web.apps.googleusercontent.com", CUSTOMER_GOOGLE_CLIENT_SECRET: "x", GOOGLE_AUDIENCES: "ios.apps.googleusercontent.com,web.apps.googleusercontent.com" }
const APPLE = { CUSTOMER_APPLE_SERVICES_ID: "com.sedra.web", APPLE_AUDIENCES: "com.sedra.app,com.sedra.web" }
const PHONE = { FIREBASE_PROJECT_ID: "proj", CUSTOMER_PHONE_SIGNIN: "1" }
const RESEND = { RESEND_API_KEY: "k", SEDRA_EMAIL_FROM: "Sedra <no-reply@example.test>" }

/** Container whose cache module fails, so the in-process fallbacks are used. */
const container = () => ({ resolve: () => { throw new Error("no cache in unit tests") } })

describe("customerAuthStatus: available vs production", () => {
  it("production today (phone flag on, Spark plan, nothing else): phone is test_only, every other method off", () => {
    const s = customerAuthStatus({ ...PROD, ...PHONE, GOOGLE_AUDIENCES: "ios", APPLE_AUDIENCES: "com.sedra.app" })
    expect(s.phone).toEqual({ available: true, production: false, status: "test_only", proves: "phone" })
    expect(s.email.status).toBe("off")
    expect(s.google.status).toBe("off")
    expect(s.apple.status).toBe("off")
    expect(productionSignInMethods({ ...PROD, ...PHONE })).toEqual({ email: false, apple: false, google: false, phone: false })
  })
  it("phone becomes production only with SEDRA_PHONE_PRODUCTION=1 (owner: Blaze plan and real-device test done)", () => {
    expect(customerAuthStatus({ ...PROD, ...PHONE, SEDRA_PHONE_PRODUCTION: "1" }).phone.status).toBe("production")
    expect(customerAuthStatus({ ...PROD, SEDRA_PHONE_PRODUCTION: "1" }).phone.status).toBe("off")
  })
  it("email codes: logged-only codes in local development are test_only; a configured provider is production", () => {
    expect(customerAuthStatus(LOCAL).email).toMatchObject({ available: true, production: false, status: "test_only" })
    expect(customerAuthStatus(PROD).email.status).toBe("off")
    expect(customerAuthStatus({ ...PROD, ...RESEND }).email.status).toBe("production")
  })
  it("Google needs the web client id in GOOGLE_AUDIENCES plus its secret; Apple needs the Services ID in APPLE_AUDIENCES", () => {
    expect(customerAuthStatus({ ...PROD, ...GOOGLE }).google.status).toBe("production")
    expect(customerAuthStatus({ ...PROD, ...GOOGLE, GOOGLE_AUDIENCES: "ios.apps.googleusercontent.com" }).google.status).toBe("off")
    expect(customerAuthStatus({ ...PROD, ...GOOGLE, CUSTOMER_GOOGLE_CLIENT_SECRET: "" }).google.status).toBe("off")
    expect(customerAuthStatus({ ...PROD, ...APPLE }).apple).toMatchObject({ production: true, proves: "email" })
    expect(customerAuthStatus({ ...PROD, ...APPLE, APPLE_AUDIENCES: "com.sedra.app" }).apple.status).toBe("off")
  })
  it("the providers endpoint keeps its four booleans and adds `methods`", () => {
    const keep = { ...process.env }
    try {
      Object.assign(process.env, PROD, PHONE)
      const p: any = customerProviders()
      expect(p.phone).toBe(true)
      expect(p.methods.phone.production).toBe(false)
      expect(Object.keys(p).sort()).toEqual(["apple", "email", "google", "methods", "phone"])
    } finally { process.env = keep }
  })
})

describe("email-code abuse limits", () => {
  // First: the deployment-wide counter is shared by every test in this file.
  it("refuses everyone once the deployment's daily budget is spent", async () => {
    const c = container()
    await emailCodeSendAllowed(c, "cust", "a@example.test", { SEDRA_EMAIL_DAILY_BUDGET: "2" })
    await emailCodeSendAllowed(c, "cust", "b@example.test", { SEDRA_EMAIL_DAILY_BUDGET: "2" })
    await expect(emailCodeSendAllowed(c, "cust", "c@example.test", { SEDRA_EMAIL_DAILY_BUDGET: "2" })).rejects.toMatchObject({ details: { reason: "daily_budget_reached" } })
  })
  it("caps codes per address per hour, independently per namespace", async () => {
    const c = container()
    for (let i = 0; i < EMAIL_CODE_LIMITS.perHour; i++) await emailCodeSendAllowed(c, "cust", "victim1@example.test", {})
    await expect(emailCodeSendAllowed(c, "cust", "victim1@example.test", {})).rejects.toMatchObject({ code: "rate_limited", details: { reason: "address_hourly_limit" } })
    await expect(emailCodeSendAllowed(c, "app", "victim1@example.test", {})).resolves.toBeUndefined()
  })
  it("stops guessing across codes after too many wrong codes in a day", async () => {
    const c = container()
    for (let i = 0; i < EMAIL_CODE_LIMITS.failuresPerDay; i++) await recordEmailCodeFailure(c, "cust", "victim2@example.test")
    await expect(emailCodeVerifyAllowed(c, "cust", "victim2@example.test")).rejects.toMatchObject({ details: { reason: "too_many_attempts" } })
    await expect(emailCodeSendAllowed(c, "cust", "victim2@example.test", {})).rejects.toMatchObject({ details: { reason: "too_many_attempts" } })
  })
  it("startEmailSignIn applies them before sending, and a wrong code counts against the address", async () => {
    const keep = { ...process.env }
    const logger = { info: jest.fn() }
    const c = { resolve: (k: any) => { if (k === "logger") return logger; throw new Error("no cache") } }
    try {
      process.env.NODE_ENV = "test"
      for (const k of Object.keys(process.env)) if (k.startsWith("RAILWAY_")) delete process.env[k]
      const email = "limits-flow@example.test"
      await expect(startEmailSignIn(c, email)).resolves.toMatchObject({ sent: true, delivery: "dev_log" })
      const code = String(logger.info.mock.calls[0][0]).match(/code=(\d{6})/)![1]
      const wrong = code === "000000" ? "000001" : "000000"
      await expect(consumeEmailCode(c, email, wrong, "cust")).rejects.toMatchObject({ details: { reason: "invalid_code" } })
      for (let i = 1; i < EMAIL_CODE_LIMITS.failuresPerDay; i++) await recordEmailCodeFailure(c, "cust", email)
      // Even the right code is refused now: the wrong code above counted towards the address's daily failures.
      await expect(consumeEmailCode(c, email, code, "cust")).rejects.toMatchObject({ details: { reason: "too_many_attempts" } })
    } finally { process.env = keep }
  })
})

describe("Firebase phone sign-in token", () => {
  const keep = { ...process.env }
  beforeEach(() => { Object.assign(process.env, PHONE); verifyJwt.mockReset() })
  afterAll(() => { process.env = keep })
  const claims = (ageS: number) => ({ sub: "fb-uid", phone_number: "+97336000000", auth_time: Math.floor(Date.now() / 1000) - ageS, firebase: { sign_in_provider: "phone" } })

  it("accepts a code confirmed within 10 minutes, once", async () => {
    verifyJwt.mockResolvedValue(claims(30))
    const c = container()
    await expect(verifyFirebasePhone("token-a", c)).resolves.toEqual({ subject: "fb-uid", phone: "+97336000000" })
    await expect(verifyFirebasePhone("token-a", c)).rejects.toMatchObject({ details: { reason: "token_reused" } })
  })
  it("refuses an old confirmation (a refreshed Firebase token keeps the original auth_time)", async () => {
    verifyJwt.mockResolvedValue(claims(3600))
    await expect(verifyFirebasePhone("token-b", container())).rejects.toMatchObject({ details: { reason: "verification_too_old" } })
  })
  it("stays off without CUSTOMER_PHONE_SIGNIN", async () => {
    delete process.env.CUSTOMER_PHONE_SIGNIN
    await expect(verifyFirebasePhone("token-c")).rejects.toMatchObject({ details: { reason: "provider_not_configured" } })
    expect(verifyJwt).not.toHaveBeenCalled()
  })
})
