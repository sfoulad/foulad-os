import crypto from "crypto"
import { ContainerRegistrationKeys, Modules, generateJwtToken } from "@medusajs/framework/utils"
import { createCustomersWorkflow } from "@medusajs/medusa/core-flows"
import { FouladError } from "./errors"
import { rejectToken, verifyApple, verifyGoogle, verifyJwt } from "./app-auth"
import { appleEmailAuthoritative, asciiEmail, emailProven, googleEmailAuthoritative, ilikeExact, linkRequired } from "./identity-policy"
import { AGENT_GOVERNANCE_MODULE } from "../../modules/agent-governance"
import jwt from "jsonwebtoken"
import { sendEmail, emailConfigured } from "./email"
import { isTestEmail } from "./test-accounts"
import { QA_CUSTOMER_FLAG, testCredential } from "./qa-auth"
import { isLocalDevelopment } from "./runtime-env"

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

export function customerProviders() {
  return {
    // Phone codes via Firebase Authentication (free Spark plan, test numbers only): prepared, off until approved.
    phone: !!process.env.FIREBASE_PROJECT_ID && process.env.CUSTOMER_PHONE_SIGNIN === "1",
    email: emailConfigured() || isLocalDevelopment(),
    apple: !!process.env.CUSTOMER_APPLE_SERVICES_ID && list(process.env.APPLE_AUDIENCES).includes(process.env.CUSTOMER_APPLE_SERVICES_ID),
    google: !!process.env.CUSTOMER_GOOGLE_CLIENT_ID && !!process.env.CUSTOMER_GOOGLE_CLIENT_SECRET && list(process.env.GOOGLE_AUDIENCES).includes(process.env.CUSTOMER_GOOGLE_CLIENT_ID),
  }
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
export async function startEmailSignIn(c: C, emailRaw: string, locale: "en" | "ar" = "en", devSecret?: string | null, ns: "cust" | "app" | "link" = "cust") {
  const email = normEmail(emailRaw)
  if (!EMAIL.test(email)) throw new FouladError("invalid_input", "Enter a valid email address", { reason: "invalid_email" })
  const credential = testCode(email, devSecret)
  const test = credential !== null
  if (!test && !customerProviders().email) throw new FouladError("conflict", "Email sign-in is not available yet", { reason: "email_not_configured" })
  const key = `sedra:${ns}:otp:${sha(email)}`
  const prev = await get(c, key)
  if (prev && Date.now() - prev.sent_at < 30_000) throw new FouladError("rate_limited", "Wait a few seconds before asking for another code", { retry_after_ms: 30_000 - (Date.now() - prev.sent_at) })
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0")
  await put(c, key, { hash: sha(`${email}:${code}`), attempts: 0, sent_at: Date.now(), credential }, 600)
  if (test) return { sent: true, delivery: "test", expires_in: 600, test_code: code }
  const ar = locale === "ar"
  // A link code ("link" namespace, never valid for signing in) says it ADDS this address to an existing account.
  const link = ns === "link"
  const delivery = await sendEmail(c, {
    to: email,
    subject: link
      ? (ar ? `رمز إضافة هذا البريد إلى حسابك في سدرة: ${code}` : `Code to add this email to your Sedra account: ${code}`)
      : (ar ? `رمز الدخول إلى سدرة: ${code}` : `Your Sedra sign-in code: ${code}`),
    text: link
      ? (ar ? `رمز إضافة هذا البريد الإلكتروني إلى حساب في سدرة: ${code}\nصالح لمدة 10 دقائق. إذا لم تطلبه فلا تشاركه مع أحد وتجاهل هذه الرسالة.` : `Someone signed in to a Sedra account asked to add this email address to it. The code is ${code}.\nIt is valid for 10 minutes. If this was not you, do not share the code and ignore this email.`)
      : (ar ? `رمز الدخول: ${code}\nصالح لمدة 10 دقائق. إذا لم تطلبه فتجاهل هذه الرسالة.` : `Your sign-in code is ${code}.\nIt is valid for 10 minutes. If you did not ask for it, ignore this email.`),
    devCode: code,
  })
  return { sent: true, delivery, expires_in: 600 }
}

export async function verifyEmailCode(c: C, emailRaw: string, code: string) {
  const { email, credential } = await consumeEmailCode(c, emailRaw, code, "cust")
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
export async function verifyEmailCodeOnly(c: C, emailRaw: string, code: string, ns: "cust" | "app" | "link") {
  return (await consumeEmailCode(c, emailRaw, code, ns)).email
}

/** Checks (and consumes) an email code; also says which test credential obtained it (null: a mailed code). */
export async function consumeEmailCode(c: C, emailRaw: string, code: string, ns: "cust" | "app" | "link"): Promise<{ email: string; credential: "dev" | "qa" | null }> {
  const email = normEmail(emailRaw)
  const key = `sedra:${ns}:otp:${sha(email)}`
  const st = await get(c, key)
  if (!st) throw new FouladError("unauthenticated", "The code expired. Ask for a new one.", { reason: "code_expired" })
  if (st.attempts >= 5) { await drop(c, key); throw new FouladError("unauthenticated", "Too many attempts. Ask for a new code.", { reason: "too_many_attempts" }) }
  if (!/^\d{6}$/.test(String(code)) || sha(`${email}:${code}`) !== st.hash) {
    await put(c, key, { ...st, attempts: st.attempts + 1 }, 600)
    throw new FouladError("unauthenticated", "That code is not right", { reason: "invalid_code", attempts_left: 4 - st.attempts })
  }
  await drop(c, key)
  return { email, credential: st.credential === "qa" || st.credential === "dev" ? st.credential : null }
}

/* ---------------------------------------------------------------- Apple / Google ID tokens */

/** Firebase Authentication ID token for a verified phone number (Spark plan; real SMS stays off until approved). */
export async function verifyFirebasePhone(idToken: string) {
  const project = process.env.FIREBASE_PROJECT_ID
  if (!project || process.env.CUSTOMER_PHONE_SIGNIN !== "1") throw new FouladError("conflict", "Phone sign-in is not available", { reason: "provider_not_configured" })
  let c: any
  try { c = await verifyJwt(idToken, "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com", { issuer: `https://securetoken.google.com/${project}`, audience: project }) }
  catch (e: any) { throw rejectToken("phone", "Invalid phone sign-in token", e) }
  if (c.firebase?.sign_in_provider !== "phone" || !c.phone_number) throw new FouladError("unauthenticated", "Not a phone sign-in")
  return { subject: String(c.sub), phone: String(c.phone_number) }
}

export async function signInWithProviderToken(c: C, provider: "apple" | "google" | "phone", idToken: string, nonce?: string, fullName?: string | null, linkTo?: string | null) {
  // A phone number never links to an existing account by itself (no email proof): new account, or explicit linking.
  return signInIdentity(c, await verifyCustomerIdent(provider, idToken, nonce, fullName), linkTo)
}

export type Ident = { provider: string; subject: string; email: string | null; emailVerified: boolean; emailAuthoritative?: boolean; privateRelay: boolean; name?: string | null }

/** Finds or creates the customer for a verified identity; optionally links it to the signed-in customer. */
export async function signInIdentity(c: C, id: Ident, linkTo?: string | null) {
  const auth = c.resolve(Modules.AUTH)
  const customers = c.resolve(Modules.CUSTOMER)
  const proven = emailProven(id)
  let emailConflictWith: string | null = null
  const [pi] = await auth.listProviderIdentities({ provider: id.provider, entity_id: id.subject }, { take: 1 })
  let authIdentityId: string | null = pi?.auth_identity_id ?? null
  let customerId: string | null = null
  if (authIdentityId) {
    const ai = await auth.retrieveAuthIdentity(authIdentityId)
    customerId = ai.app_metadata?.customer_id ?? null
    if (linkTo && customerId && customerId !== linkTo) throw new FouladError("conflict", "This sign-in method already belongs to another Sedra account", { reason: "identity_in_use" })
  }
  if (!customerId) {
    if (linkTo) customerId = linkTo
    else if (id.email && id.emailVerified && asciiEmail(id.email)) {
      // The registered account with this email (any case). A relay address only ever matches the account created
      // with that same relay address.
      const [cu] = await customers.listCustomers({ email: { $ilike: ilikeExact(id.email) }, has_account: true }, { take: 1 })
      if (cu) {
        // Joined only when BOTH emails are proven: this sign-in's, and the account's own (by one of its methods).
        if (!proven) throw linkRequired(id.provider, false)
        if (await customerEmailProven(c, cu)) customerId = cu.id
        // The account holds an address nobody proved (a stock email-and-password registration: possibly squatted).
        // It is never joined or changed. The person who PROVES the address gets their own account below, with a
        // placeholder email (the address stays taken in the unique (email, has_account) index), the proven method,
        // and a record for support, who can move the address later. Guest orders follow the proven method (F1).
        else {
          emailConflictWith = cu.id
          // The same person may already have their own account from an earlier proven sign-in at this address (for
          // example Google first, then an email code): join THAT account, never the unproven one, and never create a
          // second placeholder account.
          customerId = await provenHolderOf(c, id.email, cu.id)
          if (customerId) emailConflictWith = null
        }
      }
    }
    // An email already linked as a proven method of another account (for example its secondary address) is that
    // account's: join it rather than create a duplicate.
    if (!customerId && !linkTo && proven && !emailConflictWith) customerId = await provenHolderOf(c, id.email!, "")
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
    const created = await auth.createAuthIdentities({ provider_identities: [{ provider: id.provider, entity_id: id.subject, user_metadata: { email: id.email, email_verified: id.emailVerified, email_authoritative: proven, private_relay: id.privateRelay } }], app_metadata: { customer_id: customerId } } as any)
    authIdentityId = (Array.isArray(created) ? created[0] : created).id
  }
  return { ...mintCustomerToken(c, customerId!, authIdentityId!, id.provider), customer_id: customerId, provider: id.provider.replace(/^sedra_/, ""), ...(emailConflictWith ? { email_conflict: true } : {}) }
}

/** Sign-in method (provider id) -> the `sedra_amr` claim. Stable names, reused by phone OTP (#80); see ADR 0017. */
export const AMR_OF: Record<string, "email_code" | "google" | "apple" | "phone" | "emailpass"> = {
  sedra_email: "email_code", sedra_google: "google", sedra_apple: "apple", sedra_phone: "phone", emailpass: "emailpass",
}

export function mintCustomerToken(c: C, customerId: string, authIdentityId: string, provider: string) {
  const { http } = c.resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig
  const token = generateJwtToken(
    // auth_time: when this sign-in happened (seconds); refreshes do not renew it (see requireRecentCustomerSignIn).
    // sedra_amr: the sign-in method (see step-up.ts); the step-up gate verifies it against the auth identity.
    { actor_id: customerId, actor_type: "customer", auth_identity_id: authIdentityId, auth_provider: provider, auth_time: Math.floor(Date.now() / 1000), ...(AMR_OF[provider] ? { sedra_amr: AMR_OF[provider] } : {}), mfa_enabled: false, mfa_challenge_completed_at: null, app_metadata: { customer_id: customerId }, user_metadata: {} },
    { secret: http.jwtSecret!, expiresIn: http.jwtExpiresIn, jwtOptions: http.jwtOptions } as any
  )
  return { token, token_type: "Bearer" }
}

/* ---------------------------------------------------------------- linked sign-in methods */

export async function identitiesOf(c: C, customerId: string) {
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

/**
 * The registered customer (other than `exceptId`) that already has a PROVEN sign-in method for `email`: an email code
 * for it, or a provider method recorded as authoritative for it. The oldest such method wins. Null when none.
 */
export async function provenHolderOf(c: C, email: string, exceptId: string): Promise<string | null> {
  const e = String(email).toLowerCase()
  const { rows } = await c.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(
    `/* sedra_proven_holder */ select cu.id as customer_id from provider_identity pi
       join auth_identity ai on ai.id = pi.auth_identity_id and ai.deleted_at is null
       join customer cu on cu.id = ai.app_metadata->>'customer_id' and cu.deleted_at is null and cu.has_account = true
      where pi.deleted_at is null and cu.id <> ?
        and ((pi.provider = 'sedra_email' and lower(pi.entity_id) = ?)
          or (lower(pi.user_metadata->>'email') = ? and pi.user_metadata->>'email_authoritative' = 'true'))
      order by pi.created_at asc limit 1`, [exceptId, e, e])
  return (rows as any[])[0]?.customer_id ?? null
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

/** The `sedra_amr` claim of a customer token (the sign-in method), or null. Verified by step-up.ts before use. */
export function customerAmr(authorization?: string): string | null {
  const t = (jwt.decode(String(authorization ?? "").replace(/^Bearer\s+/i, "")) as any)?.sedra_amr
  return typeof t === "string" ? t : null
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

/**
 * The verified identity behind a provider token, without signing in: Apple, Google (ID tokens) or a verified phone
 * (Firebase). This is the fresh proof every link needs.
 */
export async function verifyCustomerIdent(provider: "apple" | "google" | "phone", idToken: string, nonce?: string, fullName?: string | null): Promise<Ident> {
  if (provider === "phone") {
    const p = await verifyFirebasePhone(idToken)
    return { provider: "sedra_phone", subject: p.subject, email: null, emailVerified: false, privateRelay: false }
  }
  const id = provider === "apple" ? await verifyApple(idToken, nonce, fullName) : await verifyGoogle(idToken, nonce)
  return { provider: `sedra_${provider}`, subject: id.subject, email: id.email, emailVerified: id.emailVerified, emailAuthoritative: id.emailAuthoritative === true, privateRelay: id.privateRelay, name: id.name ?? null }
}

async function linkAudit(c: C, customerId: string, capability: string, status: "success" | "denied", provider: string, result: unknown) {
  try {
    await c.resolve(AGENT_GOVERNANCE_MODULE).createAuditLogs({ actor_type: "customer", actor_id: customerId, tenant_id: null, capability, action_class: "sensitive", status, channel: "customer", input_redacted: { provider }, result_summary: result as any, duration_ms: 0 })
  } catch (e: any) { c.resolve("logger")?.error?.(`[sedra] customer audit write failed: ${e?.message ?? e}`) }
}

/**
 * Runs a link attempt and audits every failure (customer.sign_in_methods.link_refused) with its reason code only, no
 * personal data: a bad token, an expired or foreign link request, an old sign-in, a wrong code, a method in use.
 */
export async function withLinkAudit<T>(c: C, customerId: string, provider: string, job: () => Promise<T>): Promise<T> {
  try {
    return await job()
  } catch (e: any) {
    await linkAudit(c, customerId, "customer.sign_in_methods.link_refused", "denied", provider, { reason: String(e?.details?.reason ?? e?.code ?? "error").slice(0, 60) })
    throw e
  }
}

/**
 * Attaches a freshly proven sign-in method to the signed-in shopper (owner decision 2026-11-30: no silent merging,
 * proof of ownership, same rules for web and apps). Never creates or merges an account. Refused (409 identity_in_use):
 * a method that belongs to another account, or an email address another account already holds a PROVEN method for.
 * Success is audited here (customer.sign_in_methods.link); failures by withLinkAudit.
 */
export async function linkIdentToCustomer(c: C, customerId: string, ident: Ident) {
  const provider = ident.provider.replace(/^sedra_/, "")
  const job = async () => {
    if (ident.email && asciiEmail(ident.email) && (await provenHolderOf(c, ident.email, customerId))) {
      throw new FouladError("conflict", "This sign-in method already belongs to another Sedra account", { reason: "identity_in_use" })
    }
    await signInIdentity(c, ident, customerId)
  }
  // Concurrent links of the same email to different accounts are serialized (check-then-attach under one lock).
  if (ident.email && asciiEmail(ident.email)) await withEmailLock(c, normEmail(ident.email), job)
  else await job()
  await linkAudit(c, customerId, "customer.sign_in_methods.link", "success", provider, { provider })
}

const emailLocks = new Map<string, Promise<unknown>>()
/** Runs `job` under a lock on a normalised email: Medusa's locking module (Redis in production), else in-process. */
export async function withEmailLock<T>(c: C, email: string, job: () => Promise<T>): Promise<T> {
  let locking: any = null
  try { locking = c.resolve(Modules.LOCKING) } catch {}
  if (locking?.execute) return locking.execute(`sedra:link-email:${sha(email)}`, job, { timeout: 10 })
  const prev = emailLocks.get(email) ?? Promise.resolve()
  let release!: () => void
  const mine = new Promise<void>((r) => (release = r))
  const chained = prev.then(() => mine)
  emailLocks.set(email, chained)
  await prev
  try { return await job() } finally { release(); if (emailLocks.get(email) === chained) emailLocks.delete(email) }
}

/** The step-up gate (step-up.ts, loaded lazily: step-up.ts imports this module). */
const strongGate = (c: C, customerId: string, authorization?: string): Promise<void> => require("./step-up").requireStrongRecentSignIn(c, customerId, authorization)

/** Apps: links Apple, Google or a verified phone to the signed-in shopper (recent sign-in, fresh token, audited). */
export async function linkCustomerSignInMethod(c: C, customerId: string, authorization: string | undefined, provider: "apple" | "google" | "phone", idToken: string, nonce?: string) {
  return withLinkAudit(c, customerId, provider, async () => {
    await strongGate(c, customerId, authorization)
    await linkIdentToCustomer(c, customerId, await verifyCustomerIdent(provider, idToken, nonce))
  })
}

/** Web and apps: links an email address proven by a link code sent to it (recent sign-in, audited). */
export async function linkCustomerEmail(c: C, customerId: string, authorization: string | undefined, email: string, code: string) {
  return withLinkAudit(c, customerId, "email", async () => {
    await strongGate(c, customerId, authorization)
    const { email: proven } = await consumeEmailCode(c, email, code, "link")
    await linkIdentToCustomer(c, customerId, { provider: "sedra_email", subject: proven, email: proven, emailVerified: true, emailAuthoritative: true, privateRelay: false })
  })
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
