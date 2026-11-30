import crypto from "crypto"
import { ContainerRegistrationKeys, Modules, generateJwtToken } from "@medusajs/framework/utils"
import { createCustomersWorkflow } from "@medusajs/medusa/core-flows"
import { FouladError } from "./errors"
import { rejectToken, verifyApple, verifyGoogle, verifyJwt } from "./app-auth"
import { appleEmailAuthoritative, asciiEmail, emailProven, googleEmailAuthoritative, ilikeExact, linkRequired } from "./identity-policy"
import { AGENT_GOVERNANCE_MODULE } from "../../modules/agent-governance"
import jwt from "jsonwebtoken"
import { sendEmail } from "./email"
import { isTestEmail } from "./test-accounts"
import { QA_CUSTOMER_FLAG, testCredential } from "./qa-auth"
import { customerAuthStatus, offeredSignInMethods } from "./customer-auth-status"
import { assertEmailBudget } from "./email-budget"
import { EMAIL_CODE_LIMITS, emailCodeSendCheck, emailCodeVerifyCheck, lockout, markVerifiedFrom, recordEmailCodeFailure } from "./email-code-limits"
import { kvClaimOnce, withLock } from "./onboarding/kv"
import { loadPhoneSmsSettings } from "./shopper-phone/settings"
import { FICTIONAL_TEST_NUMBER } from "./shopper-phone/countries"
import { AMR_OF_PROVIDER } from "./step-up"


/**
 * One Sedra customer account for every Sedra store (independent stores, marketplaces, reservation sites).
 * Shoppers are Medusa customers in the single central customer database; their sign-in methods are Medusa auth
 * identities (actor type "customer"), separate from merchant and platform users. Methods:
 * - email: passwordless 6-digit code sent to the address (proves the email);
 * - apple / google: provider ID tokens verified against the configured audiences (web Services ID / client id).
 * A new method links to an existing account only through a PROVEN email (verified, and the provider is authoritative
 * for it; see identity-policy.ts) that matches the account case-insensitively. Nothing is merged on an unverified or
 * non-authoritative email: the shopper signs in as usual and adds the method from the account
 * (POST /sedra/customer/account/sign-in-methods: recent sign-in, audited).
 * Tokens are ordinary Medusa customer JWTs, so every /store route works unchanged.
 */
type C = any
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex")
const memory = new Map<string, { v: string; exp: number }>()
async function put(c: C, key: string, value: any, ttlS: number) {
  try { await c.resolve(Modules.CACHE).set(key, value, ttlS); return } catch {}
  memory.set(key, { v: JSON.stringify(value), exp: Date.now() + ttlS * 1000 })
}
async function get(c: C, key: string) {
  try { const v = await c.resolve(Modules.CACHE).get(key); if (v) return v } catch {}
  const m = memory.get(key)
  return m && m.exp > Date.now() ? JSON.parse(m.v) : null
}
async function drop(c: C, key: string) {
  try { await c.resolve(Modules.CACHE).invalidate(key) } catch {}
  memory.delete(key)
}

export const normEmail = (e: string) => String(e ?? "").trim().toLowerCase()
// Printable ASCII only: case-insensitive matching folds some non-ASCII letters into ASCII ones (identity-policy.ts).
const EMAIL = /^[\x21-\x3f\x41-\x7e]{1,64}@[\x21-\x3f\x41-\x7e]{1,190}\.[\x21-\x3f\x41-\x7e]{2,24}$/
const list = (v?: string) => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean)

/**
 * GET /sedra/customer/auth/providers. The four booleans mean "offer this method to shoppers" (owner decision
 * 2026-11-30: an unavailable method is never shown as active): true only when the method works for real shoppers
 * (`methods.<m>.production`), or in a local development or test process (offeredSignInMethods). Phone with Firebase
 * test numbers only is therefore false in production, although Core still accepts test-number tokens for QA.
 * `methods` carries the detail per method: available, production, status, proves, reason (customer-auth-status.ts).
 */
export function customerProviders() {
  const methods = customerAuthStatus()
  return { ...offeredSignInMethods(), methods }
}

/* ---------------------------------------------------------------- passwordless email */

/**
 * Automated tests only: reserved test addresses with a test credential (qa-auth.ts) get the code back instead of an
 * email. Returns which credential ("dev" | "qa"), recorded on the code so verification knows how it was obtained.
 */
function testCode(email: string, devSecret?: string | null) {
  return devSecret && isTestEmail(email) ? testCredential(devSecret) : null
}

/** ns separates code stores: "cust" for shoppers, "app" for merchant accounts (same rules, never interchangeable). */
export async function startEmailSignIn(c: C, emailRaw: string, locale: "en" | "ar" = "en", devSecret?: string | null, ns: "cust" | "app" = "cust", ip?: string | null) {
  const email = normEmail(emailRaw)
  if (!EMAIL.test(email)) throw new FouladError("invalid_input", "Enter a valid email address", { reason: "invalid_email" })
  const credential = testCode(email, devSecret)
  const test = credential !== null
  if (!test) {
    const st = customerAuthStatus().email
    // Monthly sending cap reached: refused as temporarily unavailable (rechecked against the shared counter).
    if (st.reason === "monthly_limit_reached") await assertEmailBudget(c)
    else if (!st.available) throw new FouladError("conflict", "Email sign-in is not available yet", { reason: "email_not_configured" })
  }
  const key = `sedra:${ns}:otp:${sha(email)}`
  const prev = await get(c, key)
  if (prev && Date.now() - prev.sent_at < 30_000) throw new FouladError("rate_limited", "Wait a few seconds before asking for another code", { retry_after_ms: 30_000 - (Date.now() - prev.sent_at) })
  if (!test) await emailCodeSendCheck(c, ns, email, ip)
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0")
  await put(c, key, { hash: sha(`${email}:${code}`), attempts: 0, sent_at: Date.now(), credential }, 600)
  if (test) return { sent: true, delivery: "test", expires_in: 600, test_code: code }
  const ar = locale === "ar"
  const delivery = await sendEmail(c, {
    to: email,
    subject: ar ? `رمز الدخول إلى سدرة: ${code}` : `Your Sedra sign-in code: ${code}`,
    text: ar ? `رمز الدخول: ${code}\nصالح لمدة 10 دقائق. إذا لم تطلبه فتجاهل هذه الرسالة.` : `Your sign-in code is ${code}.\nIt is valid for 10 minutes. If you did not ask for it, ignore this email.`,
    devCode: code,
  })
  return { sent: true, delivery, expires_in: 600 }
}

export async function verifyEmailCode(c: C, emailRaw: string, code: string, ip?: string | null) {
  const { email, credential } = await consumeEmailCode(c, emailRaw, code, "cust", ip)
  const out = await signInIdentity(c, { provider: "sedra_email", subject: email, email, emailVerified: true, emailAuthoritative: true, privateRelay: false })
  // A shopper signed in with a QA-obtained code is a QA identity for good: checkout only at test businesses.
  if (credential === "qa") await markQaCustomer(c, out.customer_id)
  return out
}

async function markQaCustomer(c: C, customerId: string) {
  const customers = c.resolve(Modules.CUSTOMER)
  const cu = await customers.retrieveCustomer(customerId)
  if (cu?.metadata?.[QA_CUSTOMER_FLAG] !== true) await customers.updateCustomers(customerId, { metadata: { ...(cu?.metadata ?? {}), [QA_CUSTOMER_FLAG]: true } })
}

/** Checks (and consumes) an email code; returns the verified, normalized email. */
export async function verifyEmailCodeOnly(c: C, emailRaw: string, code: string, ns: "cust" | "app", ip?: string | null) {
  return (await consumeEmailCode(c, emailRaw, code, ns, ip)).email
}

/**
 * Checks (and consumes) an email code; also says which test credential obtained it (null: a mailed code).
 * Serialized per address (withLock: Redis lock in production), and the attempt is counted BEFORE the comparison, so
 * parallel guesses cannot exceed the 5 attempts of a code. Wrong mailed codes also count per (address, IP)
 * (email-code-limits.ts). Same rules for shoppers ("cust") and merchant accounts ("app").
 */
export async function consumeEmailCode(c: C, emailRaw: string, code: string, ns: "cust" | "app", ip?: string | null): Promise<{ email: string; credential: "dev" | "qa" | null }> {
  const email = normEmail(emailRaw)
  const key = `sedra:${ns}:otp:${sha(email)}`
  return withLock(c, `otp:${ns}:${sha(email)}`, async () => {
    const st = await get(c, key)
    if (!st) throw new FouladError("unauthenticated", "The code expired. Ask for a new one.", { reason: "code_expired" })
    const mailed = st.credential !== "qa" && st.credential !== "dev"
    if (mailed) await emailCodeVerifyCheck(c, ns, email, ip)
    const attempts = Number(st.attempts ?? 0) + 1
    if (attempts > EMAIL_CODE_LIMITS.attemptsPerCode) { await drop(c, key); throw lockout("Too many attempts. Ask for a new code.", 0) }
    await put(c, key, { ...st, attempts }, 600)
    if (!/^\d{6}$/.test(String(code)) || sha(`${email}:${code}`) !== st.hash) {
      if (mailed) await recordEmailCodeFailure(c, ns, email, ip)
      if (attempts >= EMAIL_CODE_LIMITS.attemptsPerCode) await drop(c, key)
      throw new FouladError("unauthenticated", "That code is not right", { reason: "invalid_code", attempts_left: Math.max(0, EMAIL_CODE_LIMITS.attemptsPerCode - attempts) })
    }
    await drop(c, key)
    if (mailed) await markVerifiedFrom(c, ns, email, ip)
    return { email, credential: st.credential === "qa" || st.credential === "dev" ? st.credential : null }
  })
}

/* ---------------------------------------------------------------- Apple / Google ID tokens */

/**
 * Firebase Authentication ID token for a verified phone number. Like merchant phone verification
 * (onboarding/phone.ts): the SMS code must have been confirmed within the last 10 minutes (`auth_time`, which
 * Firebase keeps unchanged when it refreshes an ID token), and each token is used once, shopper and merchant flows
 * alike (one atomic marker per token, `phoneTokenUsedKey`, kept for an hour, the token's maximum lifetime).
 */
export const PHONE_TOKEN_MAX_AGE_S = 600
export const phoneTokenUsedKey = (idToken: string) => `sedra:phone:used:${sha(String(idToken))}`
export async function verifyFirebasePhone(idToken: string, container?: C) {
  const project = process.env.FIREBASE_PROJECT_ID
  if (!project || process.env.CUSTOMER_PHONE_SIGNIN !== "1") throw new FouladError("conflict", "Phone sign-in is not available", { reason: "provider_not_configured" })
  let c: any
  try { c = await verifyJwt(idToken, "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com", { issuer: `https://securetoken.google.com/${project}`, audience: project }) }
  catch (e: any) { throw rejectToken("phone", "Invalid phone sign-in token", e) }
  if (c.firebase?.sign_in_provider !== "phone" || !c.phone_number) throw new FouladError("unauthenticated", "Not a phone sign-in")
  const authTime = Number(c.auth_time ?? 0)
  if (!authTime || Date.now() / 1000 - authTime > PHONE_TOKEN_MAX_AGE_S) throw new FouladError("unauthenticated", "The code was confirmed too long ago. Verify your number again.", { reason: "verification_too_old" })
  if (container && !(await kvClaimOnce(container, phoneTokenUsedKey(idToken), 3600))) throw new FouladError("unauthenticated", "This verification was already used. Verify your number again.", { reason: "token_reused" })
  return { subject: String(c.sub), phone: String(c.phone_number) }
}

/** Fictional numbers (+1 NXX 555-01XX, as onboarding/phone.ts) and FIREBASE_TEST_PHONE_NUMBERS: never "verified". */
const FICTIONAL_NUMBER = /^\+1[2-9]\d{2}55501\d{2}$/
export function isTestPhoneNumber(e164: string, env: Record<string, string | undefined> = process.env) {
  const n = String(e164 ?? "").replace(/[\s()-]/g, "")
  return FICTIONAL_NUMBER.test(n) || list(env.FIREBASE_TEST_PHONE_NUMBERS).map((x) => x.replace(/[\s()-]/g, "")).includes(n)
}

export async function signInWithProviderToken(c: C, provider: "apple" | "google" | "phone", idToken: string, nonce?: string, fullName?: string | null, linkTo?: string | null, anchorSince?: number | null) {
  if (provider === "phone") {
    const p = await verifyFirebasePhone(idToken, c)
    // ADR 0018: real numbers sign in only through Core (POST /sedra/customer/auth/phone/start and /verify), which
    // enforces the SMS spending limits; a token for a real number obtained by calling Firebase directly would skip
    // them. Test numbers (no SMS is ever sent) stay accepted here for QA, with the same identity rules: the number
    // (E.164) is the identity and the verification is recorded on it (phone_e164, phone_verified_at,
    // phone_production, phone_test_number).
    // Only the fictional range counts as a test number here; a real number listed in FIREBASE_TEST_PHONE_NUMBERS is
    // still a real number and must go through Core.
    if (!FICTIONAL_TEST_NUMBER.test(String(p.phone))) throw new FouladError("conflict", "Use phone sign-in through Sedra", { reason: "phone_flow_required" })
    const { settings } = await loadPhoneSmsSettings(c)
    // Loaded at call time: shopper-phone/identity imports mintCustomerToken from this module (no import cycle at load).
    const { phoneSignIn } = require("./shopper-phone/identity") as typeof import("./shopper-phone/identity")
    const out = await phoneSignIn(c, { e164: p.phone, country: null, firebase_uid: p.subject, test_number: true, production: false }, { linkTo: linkTo ?? null, choice: null, recycleAfterDays: settings.recycle_after_days })
    return { token: out.token, token_type: out.token_type, customer_id: out.customer_id, provider: "phone" }
  }
  const id = provider === "apple" ? await verifyApple(idToken, nonce, fullName) : await verifyGoogle(idToken, nonce)
  return signInIdentity(c, { provider: `sedra_${provider}`, subject: id.subject, email: id.email, emailVerified: id.emailVerified, emailAuthoritative: id.emailAuthoritative === true, privateRelay: id.privateRelay, name: id.name ?? null, anchorSince: anchorSince ?? null }, linkTo)
}

type Ident = { provider: string; subject: string; email: string | null; emailVerified: boolean; emailAuthoritative?: boolean; privateRelay: boolean; name?: string | null; anchorSince?: number | null }

/* ---------------------------------------------------------------- phone-session anchors (ADR 0018 section 8) */

/**
 * A sign-in method added from a phone session (or that joins an account only through such a method's email) carries a
 * permanent anchor on its identity: `linked_from_phone_session: true` and `linked_at` (ISO). Every token minted from it
 * gets `sf_since` = linked_at, so it sees only data created since then, like the phone session that added it. Only a
 * method that existed before (no anchor) or support-led recovery (#76) shows older data. SMS ownership alone never
 * exposes an earlier owner's data.
 */
export const anchorOf = (r: { user_metadata?: any } | null | undefined): number | null => {
  const m = r?.user_metadata ?? {}
  if (m.linked_from_phone_session !== true) return null
  const t = Math.floor(new Date(m.linked_at ?? 0).getTime() / 1000)
  return Number.isFinite(t) && t > 0 ? t : Math.floor(Date.now() / 1000)
}
const anchorMeta = (since: number | null | undefined) => (since ? { linked_from_phone_session: true, linked_at: new Date(since * 1000).toISOString() } : {})

/**
 * Joining an existing account through a proven email: the new method inherits the anchor of the account's methods that
 * prove that email. Null (no restriction) if any of them existed without an anchor; else the earliest anchor.
 */
async function inheritedAnchor(c: C, customerId: string, email: string) {
  const rows = (await identitiesOf(c, customerId)).filter((r) => methodEmailProven(r) && String(r.user_metadata?.email ?? r.entity_id).toLowerCase() === email.toLowerCase())
  if (!rows.length || rows.some((r) => anchorOf(r) === null)) return null
  return Math.min(...rows.map((r) => anchorOf(r)!))
}

/** Finds or creates the customer for a verified identity; optionally links it to the signed-in customer. */
export async function signInIdentity(c: C, id: Ident, linkTo?: string | null) {
  const auth = c.resolve(Modules.AUTH)
  const customers = c.resolve(Modules.CUSTOMER)
  const proven = emailProven(id)
  let emailConflictWith: string | null = null
  const [pi] = await auth.listProviderIdentities({ provider: id.provider, entity_id: id.subject }, { take: 1 })
  let authIdentityId: string | null = pi?.auth_identity_id ?? null
  let customerId: string | null = null
  // ADR 0018: the anchor of an existing method, or the one a new method gets (session link or email join).
  let anchor: number | null = pi ? anchorOf(pi) : null
  if (authIdentityId) {
    const ai = await auth.retrieveAuthIdentity(authIdentityId)
    customerId = ai.app_metadata?.customer_id ?? null
    if (linkTo && customerId && customerId !== linkTo) throw new FouladError("conflict", "This sign-in method already belongs to another Sedra account", { reason: "identity_in_use" })
  }
  if (!customerId) {
    if (linkTo) { customerId = linkTo; anchor = id.anchorSince ?? null }
    else if (id.email && id.emailVerified && asciiEmail(id.email)) {
      // The registered account with this email (any case). A relay address only ever matches the account created
      // with that same relay address.
      const [cu] = await customers.listCustomers({ email: { $ilike: ilikeExact(id.email) }, has_account: true }, { take: 1 })
      if (cu) {
        // Joined only when BOTH emails are proven: this sign-in's, and the account's own (by one of its methods).
        if (!proven) throw linkRequired(id.provider, false)
        if (await customerEmailProven(c, cu)) { customerId = cu.id; anchor = await inheritedAnchor(c, cu.id, id.email) }
        // The account holds an address nobody proved (a stock email-and-password registration: possibly squatted).
        // It is never joined or changed. The person who PROVES the address gets their own account below, with a
        // placeholder email (the address stays taken in the unique (email, has_account) index), the proven method,
        // and a record for support, who can move the address later. Guest orders follow the proven method (F1).
        else emailConflictWith = cu.id
      }
    }
    if (!customerId) {
      const [first, ...rest] = String(id.name ?? "").trim().split(/\s+/)
      // Only a proven email becomes the account's email; any other stays on the sign-in method only.
      const ownEmail = proven && !emailConflictWith
      const { result } = await createCustomersWorkflow(c).run({ input: { customersData: [{ email: ownEmail ? id.email! : `${id.provider}.${sha(id.subject).slice(0, 16)}@customers.sedra.invalid`, first_name: first || null, last_name: rest.join(" ") || null, has_account: true, metadata: { sedra_account: true, created_via: id.provider, ...(emailConflictWith ? { sedra_email_conflict: true } : {}) } }] } as any })
      customerId = result[0].id
      if (emailConflictWith) {
        // For support: which accounts conflict (ids only; the proven address is on the new account's sign-in method).
        try {
          await c.resolve(AGENT_GOVERNANCE_MODULE).createAuditLogs({ actor_type: "customer", actor_id: customerId, tenant_id: null, capability: "customer.account.email_conflict", action_class: "sensitive", status: "success", channel: "customer", input_redacted: { provider: id.provider }, result_summary: { unproven_account_id: emailConflictWith, new_account_id: customerId }, duration_ms: 0 })
        } catch (e: any) { c.resolve("logger")?.error?.(`[sedra] email-conflict audit write failed: ${e?.message ?? e}`) }
      }
    }
  }
  if (!authIdentityId) {
    const created = await auth.createAuthIdentities({ provider_identities: [{ provider: id.provider, entity_id: id.subject, user_metadata: { email: id.email, email_verified: id.emailVerified, email_authoritative: proven, private_relay: id.privateRelay, ...anchorMeta(anchor) } }], app_metadata: { customer_id: customerId } } as any)
    authIdentityId = (Array.isArray(created) ? created[0] : created).id
  }
  return { ...mintCustomerToken(c, customerId!, authIdentityId!, id.provider, { sf_since: anchor }), customer_id: customerId, provider: id.provider.replace(/^sedra_/, ""), ...(emailConflictWith ? { email_conflict: true } : {}) }
}

/**
 * A Sedra customer token. `auth_time` (seconds since epoch, as #73): when the person actually signed in; a refresh
 * keeps it (customer-token-refresh.ts), so "recent sign-in" checks and the phone-session window (shopper-phone/step-up.ts)
 * cannot be renewed without signing in again. `sf_since` (seconds): set only after a phone session proved a second
 * method: when that method was linked to the account (ADR 0018). `sedra_amr` (#77's claim): how the session signed in.
 */
export function mintCustomerToken(c: C, customerId: string, authIdentityId: string, provider: string, keep: { auth_time?: number; sf_since?: number | null; sedra_amr?: string } = {}) {
  // sedra_amr (as #77): how this session signed in; "phone" for a phone code (ADR 0018).
  const amr = keep.sedra_amr ?? AMR_OF_PROVIDER[provider]
  const { http } = c.resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig
  const token = generateJwtToken(
    // auth_time: when this sign-in happened (seconds); refreshes do not renew it (see requireRecentCustomerSignIn).
    { actor_id: customerId, actor_type: "customer", auth_identity_id: authIdentityId, auth_provider: provider, auth_time: keep.auth_time ?? Math.floor(Date.now() / 1000), ...(amr ? { sedra_amr: amr } : {}), ...(keep.sf_since ? { sf_since: keep.sf_since } : {}), mfa_enabled: false, mfa_challenge_completed_at: null, app_metadata: { customer_id: customerId }, user_metadata: {} },
    { secret: http.jwtSecret!, expiresIn: http.jwtExpiresIn, jwtOptions: http.jwtOptions } as any
  )
  return { token, token_type: "Bearer" }
}

/* ---------------------------------------------------------------- linked sign-in methods */

async function identitiesOf(c: C, customerId: string) {
  const { rows } = await c.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(
    `select pi.id, pi.provider, pi.entity_id, pi.user_metadata, pi.created_at, ai.id as auth_identity_id from auth_identity ai
       join provider_identity pi on pi.auth_identity_id = ai.id and pi.deleted_at is null
      where ai.deleted_at is null and ai.app_metadata->>'customer_id' = ?`, [customerId])
  return rows as any[]
}

/**
 * Whether a sign-in method's email is proven to Sedra. Rows created since the linking policy carry
 * `email_authoritative`; older rows are judged by the same rules from what they stored (a Google Workspace row
 * cannot be recognised without `hd`, so it counts as not proven until the shopper signs in again).
 */
export function methodEmailProven(r: { provider: string; entity_id?: string; user_metadata?: any }) {
  const m = r.user_metadata ?? {}
  if (typeof m.email_authoritative === "boolean") return m.email_authoritative && !!m.email
  if (r.provider === "sedra_email") return true
  const verified = m.email_verified === true || m.email_verified === "true"
  if (r.provider === "sedra_google") return googleEmailAuthoritative(m.email ?? null, verified, undefined)
  if (r.provider === "sedra_apple") return appleEmailAuthoritative(m.email ?? null, verified, m.private_relay === true)
  return false
}

/** Whether a registered customer's own email is proven by one of its sign-in methods (an email code, or a proven provider email). */
export async function customerEmailProven(c: C, cu: { id: string; email?: string | null }) {
  const email = String(cu.email ?? "").toLowerCase()
  if (!asciiEmail(email) || /\.invalid$/.test(email)) return false
  const rows = await identitiesOf(c, cu.id)
  return rows.some((r) => {
    if (r.provider === "sedra_email") return String(r.entity_id).toLowerCase() === email
    return methodEmailProven(r) && String(r.user_metadata?.email ?? "").toLowerCase() === email
  })
}

/**
 * Whether a registered customer has a verified contact (ADR 0016, owner decisions 2 and 3): a sign-in method with a
 * proven email (methodEmailProven: email code, or authoritative Google or Apple) or a verified phone
 * (methodPhoneVerified: a recorded production verification of a real number; customerHasVerifiedPhone). Wider than
 * customerEmailProven on purpose: when a proven address is already held by an unproven password account, the linking
 * policy (ADR 0017) creates a separate account with a placeholder email and keeps the proven address only on its
 * sign-in method; that account must qualify.
 */
export async function customerHasVerifiedContact(c: C, customerId: string) {
  return (await identitiesOf(c, customerId)).some((r) => methodEmailProven(r) || methodPhoneVerified(r))
}

const RECENT_SIGN_IN_MIN = 10
/**
 * When the shopper actually signed in: the `auth_time` claim Sedra puts in its own customer tokens (mintCustomerToken,
 * carried unchanged through the store handoff). Medusa's stock /auth/token/refresh mints tokens without it, and `iat`
 * is renewed by refreshes, so it is never used: no `auth_time` means "not a recent sign-in".
 */
export function customerAuthTime(authorization?: string): number | null {
  const token = String(authorization ?? "").replace(/^Bearer\s+/i, "")
  const t = (jwt.decode(token) as any)?.auth_time
  return typeof t === "number" && Number.isFinite(t) ? t : null
}

/** A shopper adds a sign-in method only within 10 minutes of signing in (as the app's linkIdentity). */
export function requireRecentCustomerSignIn(authorization?: string) {
  const authTime = customerAuthTime(authorization)
  if (authTime === null || Date.now() / 1000 - authTime > RECENT_SIGN_IN_MIN * 60) {
    throw new FouladError("forbidden", "Please sign in again to add a sign-in method", { reason: "recent_auth_required", max_age_minutes: RECENT_SIGN_IN_MIN }, {
      en: "Please sign in again, then add the sign-in method.", ar: "يرجى تسجيل الدخول مرة أخرى، ثم إضافة طريقة الدخول.",
    })
  }
}

/** Links Apple or Google to the signed-in shopper: recent sign-in, never another account's method, audited. */
/** `anchorSince`: the linking session's window when it is a phone-origin session (ADR 0018): the new method keeps it. */
export async function linkCustomerSignInMethod(c: C, customerId: string, authorization: string | undefined, provider: "apple" | "google", idToken: string, nonce?: string, anchorSince?: number | null) {
  requireRecentCustomerSignIn(authorization)
  const auditRow = async (capability: string, status: "success" | "denied", result: unknown) => {
    try {
      await c.resolve(AGENT_GOVERNANCE_MODULE).createAuditLogs({ actor_type: "customer", actor_id: customerId, tenant_id: null, capability, action_class: "sensitive", status, channel: "customer", input_redacted: { provider }, result_summary: result as any, duration_ms: 0 })
    } catch (e: any) { c.resolve("logger")?.error?.(`[sedra] customer audit write failed: ${e?.message ?? e}`) }
  }
  try {
    await signInWithProviderToken(c, provider, idToken, nonce, null, customerId, anchorSince)
  } catch (e: any) {
    if (e?.details?.reason === "identity_in_use") await auditRow("customer.sign_in_methods.link_refused", "denied", { reason: "identity_in_use" })
    throw e
  }
  await auditRow("customer.sign_in_methods.link", "success", { provider })
}

export async function listSignInMethods(c: C, customerId: string) {
  const rows = await identitiesOf(c, customerId)
  return rows.map((r) => ({
    id: r.id, method: String(r.provider).replace(/^sedra_/, ""), label: r.provider === "emailpass" ? "Email and password" : r.provider === "sedra_email" ? "Email code" : r.provider === "sedra_apple" ? "Apple" : r.provider === "sedra_google" ? "Google" : r.provider,
    email: r.user_metadata?.email ?? (String(r.entity_id).includes("@") ? r.entity_id : null), email_verified: r.user_metadata?.email_verified ?? r.provider === "sedra_email",
    email_authoritative: methodEmailProven(r), added_at: r.created_at,
  }))
}

export async function removeSignInMethod(c: C, customerId: string, providerIdentityId: string) {
  const rows = await identitiesOf(c, customerId)
  const r = rows.find((x) => x.id === providerIdentityId)
  if (!r) throw new FouladError("not_found", "Sign-in method not found")
  if (rows.length <= 1) throw new FouladError("conflict", "This is your only way to sign in. Add another method first.", { reason: "last_method" })
  const auth = c.resolve(Modules.AUTH)
  const siblings = rows.filter((x) => x.auth_identity_id === r.auth_identity_id)
  if (siblings.length <= 1) await auth.deleteAuthIdentities([r.auth_identity_id])
  else await auth.deleteProviderIdentities([r.id])
  return { removed: providerIdentityId }
}

/* ---------------------------------------------------------------- hub sign-in codes (redirect flows) */

/** One-time code (2 minutes) that the central account page exchanges for a token after an Apple/Google redirect. */
export async function issueCompletionCode(c: C, payload: { token: string; customer_id: string; return_to: string | null }) {
  const code = `sdr_cs_${crypto.randomBytes(24).toString("base64url")}`
  await put(c, `sedra:cust:complete:${sha(code)}`, payload, 120)
  return code
}
export async function takeCompletionCode(c: C, code: string) {
  const k = `sedra:cust:complete:${sha(String(code))}`
  const v = await get(c, k)
  if (!v) throw new FouladError("unauthenticated", "Sign-in expired. Try again.", { reason: "invalid_code" })
  await drop(c, k)
  return v
}

/* ---------------------------------------------------------------- verified phone (owner decision 2026-11-30) */

/** Whether a phone sign-in method row records a production verification of a real number. */
export function methodPhoneVerified(r: { provider: string; user_metadata?: any }) {
  const m = r.user_metadata ?? {}
  return r.provider === "sedra_phone" && typeof m.phone_e164 === "string" && !!m.phone_verified_at && m.phone_production === true && m.phone_test_number !== true && !isTestPhoneNumber(m.phone_e164)
}

/**
 * Whether a registered customer has a verified mobile number (owner decision 2026-11-30: a verified phone-only account
 * satisfies a business's mandatory sign-in requirement). Only phone methods with a recorded production verification
 * of a real number count (methodPhoneVerified): identities from before this record, Firebase test numbers and
 * fictional numbers never do. Not wired into checkout here: the checkout rule (PR #73) uses it.
 */
export async function customerHasVerifiedPhone(c: C, customerId: string) {
  return (await identitiesOf(c, customerId)).some((r) => methodPhoneVerified(r))
}
