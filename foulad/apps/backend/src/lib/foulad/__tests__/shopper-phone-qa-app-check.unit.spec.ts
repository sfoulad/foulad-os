/**
 * App Check on shopper phone start/verify: a fictional test number in a QA context (qa mode) needs no token; nothing else
 * is relaxed. Same mocks as shopper-phone-d15.unit.spec.ts; no test reaches Firebase.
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
import { memoryCounterStore, setCounterStoreForTests } from "../shopper-phone/counters"
import { setIdentityToolkitTransportForTests } from "../shopper-phone/identity-toolkit"
import { setAppCheckVerifierForTests } from "../shopper-phone/app-check"
import { setFirebaseTokenVerifierForTests, startPhoneSignIn, verifyPhoneSignIn } from "../shopper-phone/flow"
import { setKeyLockdownForTests } from "../shopper-phone/key-probe"
import { runInQaContext } from "../customer-auth-v2"

const WEB_APP = "1:123456789:web:abc"
const FICTIONAL = "+16505550102"
const REAL = "+97336001234"
const BASE = { NODE_ENV: "production", FIREBASE_TEST_PHONE_NUMBERS: `${FICTIONAL},+12025550123,${REAL}`, FIREBASE_PROJECT_ID: "proj", FIREBASE_PROJECT_NUMBER: "123456789", CUSTOMER_PHONE_SIGNIN: "1", SEDRA_PHONE_VERIFICATION: "1", FIREBASE_AUTH_SERVER_API_KEY: "server-key", SEDRA_PHONE_RECAPTCHA_SITE_KEY: "site-key", FIREBASE_APP_CHECK_APP_IDS: WEB_APP, SEDRA_STOREFRONT_IP_SECRET: "s".repeat(40) }
const QA = { ...BASE, SEDRA_CUSTOMER_AUTH_V2: "qa" }
const CAPTCHA = { kind: "enterprise" as const, token: "t", client: "web" as const, assessment_token: "a" }
const TOKEN = `${Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "k" })).toString("base64url")}.${Buffer.from("{}").toString("base64url")}.sig`

function container() {
  const rows: any[] = [{ id: "oset_1", key: "shopper_phone_sms", value: { value: { sms_enabled: true } } }]
  const onboarding = {
    listOnboardingSettings: async (f: any) => rows.filter((r) => !f?.key || r.key === f.key),
    createOnboardingSettings: async (d: any) => rows.push({ id: `oset_${rows.length + 1}`, ...d }),
    updateOnboardingSettings: async () => undefined,
    createOnboardingSettingRevisions: async () => undefined,
    listOnboardingSettingRevisions: async () => [],
  }
  return { resolve: (k: string) => { if (k === ONBOARDING_MODULE) return onboarding; if (k === "logger") return { info: jest.fn(), warn: jest.fn(), error: jest.fn() }; throw new Error(`no ${k}`) } }
}
function firebase() {
  const sends: any[] = []
  setIdentityToolkitTransportForTests(async (url, init) => {
    const path = url.split("/v1/")[1].split("?")[0]
    if (init.headers["X-Goog-Api-Key"] !== "server-key") return { status: 403, json: async () => ({ error: { code: 403, status: "PERMISSION_DENIED", details: [{ reason: "API_KEY_SERVICE_BLOCKED" }] } }) }
    if (path === "accounts:sendVerificationCode") { sends.push(init.headers); return { status: 200, json: async () => ({ sessionInfo: "session-1" }) } }
    return { status: 200, json: async () => ({ idToken: "firebase-id-token", phoneNumber: FICTIONAL }) }
  })
  return sends
}
let seq = 0
const ip = () => `198.51.100.${++seq % 250}`
type Over = { env?: any; token?: string; purpose?: "shopper" | "merchant"; qa?: boolean }
const start = (c: any, phone: string, o: Over = {}) =>
  runInQaContext(o.qa ?? true, () => startPhoneSignIn(c, { phone, recaptcha: CAPTCHA, purpose: o.purpose }, { ip: ip(), appCheckHeader: o.token, env: o.env ?? QA }))
const verify = (c: any, id: string, o: Over = {}) =>
  runInQaContext(o.qa ?? true, () => verifyPhoneSignIn(c, { verification_id: id, code: "123456" }, { appCheckHeader: o.token, env: o.env ?? QA }))

beforeEach(() => {
  setCounterStoreForTests(memoryCounterStore())
  setAppCheckVerifierForTests(async () => ({ sub: WEB_APP }))
  setFirebaseTokenVerifierForTests(async () => ({ subject: "fb-uid", phone: FICTIONAL }))
  setKeyLockdownForTests(null)
  phoneSignIn.mockReset(); phoneSignIn.mockResolvedValue({ customer_id: "cus_1" })
})
afterAll(() => { setCounterStoreForTests(null); setAppCheckVerifierForTests(null); setIdentityToolkitTransportForTests(null); setFirebaseTokenVerifierForTests(null) })

describe("App Check for fictional test numbers in a QA context", () => {
  it("start: fictional number + QA context + no token is allowed, and no App Check token is forwarded", async () => {
    const sends = firebase()
    await expect(start(container(), FICTIONAL)).resolves.toMatchObject({ verification_id: expect.stringMatching(/^pv_/) })
    expect(sends).toHaveLength(1)
    expect(sends[0]["X-Firebase-AppCheck"]).toBeUndefined()
  })
  it("start: the same number outside a QA context is still app_check_required (nothing sent)", async () => {
    const sends = firebase()
    // qa mode but no QA context: the phone flow is not confined to test numbers; the fictional number still needs a token.
    await expect(start(container(), FICTIONAL, { qa: false })).rejects.toMatchObject({ details: { reason: "app_check_required" } })
    expect(sends).toHaveLength(0)
  })
  it("start: the 'on' mode (not qa) is unchanged, even inside a QA context", async () => {
    firebase()
    await expect(start(container(), FICTIONAL, { env: { ...BASE, SEDRA_CUSTOMER_AUTH_V2: "1" } })).rejects.toMatchObject({ details: { reason: "app_check_required" } })
  })
  it("start: a real number in a QA context is refused as phone_test_only (never reaches App Check)", async () => {
    const sends = firebase()
    await expect(start(container(), "+97336001299")).rejects.toMatchObject({ details: { reason: "phone_test_only" } })
    expect(sends).toHaveLength(0)
  })
  it("start: a real number listed in FIREBASE_TEST_PHONE_NUMBERS is not a test number and not exempt", async () => {
    const sends = firebase()
    await expect(start(container(), REAL)).rejects.toMatchObject({ details: { reason: "phone_test_only" } })
    expect(sends).toHaveLength(0)
  })
  it("start: merchant purpose is never exempt, even for a fictional number in a QA context", async () => {
    const sends = firebase()
    await expect(start(container(), FICTIONAL, { purpose: "merchant" })).rejects.toMatchObject({ details: { reason: "app_check_required" } })
    expect(sends).toHaveLength(0)
  })
  it("start: an invalid token on a fictional number in a QA context is refused", async () => {
    const sends = firebase()
    setAppCheckVerifierForTests(async () => { throw new Error("bad signature") })
    await expect(start(container(), FICTIONAL, { token: TOKEN })).rejects.toMatchObject({ details: { reason: "app_check_invalid" } })
    expect(sends).toHaveLength(0)
  })
  it("start: a valid token is still verified and forwarded", async () => {
    const sends = firebase()
    await start(container(), FICTIONAL, { token: TOKEN })
    expect(sends[0]["X-Firebase-AppCheck"]).toBe(TOKEN)
  })

  describe("verify", () => {
    it("fictional number + QA context + no token: allowed", async () => {
      firebase(); const c = container()
      const { verification_id } = await start(c, FICTIONAL)
      await expect(verify(c, verification_id)).resolves.toMatchObject({ customer_id: "cus_1", provider: "phone" })
      expect(phoneSignIn.mock.calls[0][1]).toMatchObject({ e164: FICTIONAL, test_number: true })
    })
    it("outside a QA context: still app_check_required", async () => {
      firebase(); const c = container()
      const { verification_id } = await start(c, FICTIONAL)
      await expect(verify(c, verification_id, { qa: false })).rejects.toMatchObject({ details: { reason: "app_check_required" } })
    })
    it("an invalid token is refused", async () => {
      firebase(); const c = container()
      const { verification_id } = await start(c, FICTIONAL)
      setAppCheckVerifierForTests(async () => { throw new Error("bad signature") })
      await expect(verify(c, verification_id, { token: TOKEN })).rejects.toMatchObject({ details: { reason: "app_check_invalid" } })
    })
  })
})
