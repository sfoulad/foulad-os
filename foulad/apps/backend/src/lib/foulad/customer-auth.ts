import crypto from "crypto"
import { ContainerRegistrationKeys, Modules, generateJwtToken } from "@medusajs/framework/utils"
import { createCustomersWorkflow } from "@medusajs/medusa/core-flows"
import { FouladError } from "./errors"
import { linkRequired, rejectToken, verifyApple, verifyGoogle, verifyJwt } from "./app-auth"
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
 * A new method links to an existing account only through a provider-VERIFIED email that matches the account, and only
 * when the provider is AUTHORITATIVE for it (Google: Gmail, or Workspace with a matching `hd`; see app-auth.ts). Apple
 * private-relay addresses never match. Nothing is merged on an unverified or non-authoritative email: the shopper
 * signs in as usual and adds the method from the account (POST /sedra/customer/account/sign-in-methods).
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
const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,24}$/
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
export async function startEmailSignIn(c: C, emailRaw: string, locale: "en" | "ar" = "en", devSecret?: string | null, ns: "cust" | "app" = "cust") {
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
  const delivery = await sendEmail(c, {
    to: email,
    subject: ar ? `رمز الدخول إلى سدرة: ${code}` : `Your Sedra sign-in code: ${code}`,
    text: ar ? `رمز الدخول: ${code}\nصالح لمدة 10 دقائق. إذا لم تطلبه فتجاهل هذه الرسالة.` : `Your sign-in code is ${code}.\nIt is valid for 10 minutes. If you did not ask for it, ignore this email.`,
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
export async function verifyEmailCodeOnly(c: C, emailRaw: string, code: string, ns: "cust" | "app") {
  return (await consumeEmailCode(c, emailRaw, code, ns)).email
}

/** Checks (and consumes) an email code; also says which test credential obtained it (null: a mailed code). */
export async function consumeEmailCode(c: C, emailRaw: string, code: string, ns: "cust" | "app"): Promise<{ email: string; credential: "dev" | "qa" | null }> {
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
  if (provider === "phone") {
    const p = await verifyFirebasePhone(idToken)
    // A phone number never links to an existing account by itself (no email proof): new account, or explicit linking.
    return signInIdentity(c, { provider: "sedra_phone", subject: p.subject, email: null, emailVerified: false, privateRelay: false }, linkTo)
  }
  const id = provider === "apple" ? await verifyApple(idToken, nonce, fullName) : await verifyGoogle(idToken, nonce)
  return signInIdentity(c, { provider: `sedra_${provider}`, subject: id.subject, email: id.email, emailVerified: id.emailVerified, emailAuthoritative: id.emailAuthoritative === true, privateRelay: id.privateRelay, name: id.name ?? null }, linkTo)
}

type Ident = { provider: string; subject: string; email: string | null; emailVerified: boolean; emailAuthoritative?: boolean; privateRelay: boolean; name?: string | null }

/** Finds or creates the customer for a verified identity; optionally links it to the signed-in customer. */
export async function signInIdentity(c: C, id: Ident, linkTo?: string | null) {
  const auth = c.resolve(Modules.AUTH)
  const customers = c.resolve(Modules.CUSTOMER)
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
    else if (id.email && id.emailVerified && !id.privateRelay) {
      // Link to the registered account with this provider-verified email (never on an unverified one).
      const [cu] = await customers.listCustomers({ email: id.email, has_account: true }, { take: 1 })
      // Only an authoritative email links; otherwise no link and no second account (see app-auth.ts linkRequired).
      if (cu && !id.emailAuthoritative) throw linkRequired(id.provider, false)
      customerId = cu?.id ?? null
    }
    if (!customerId) {
      const [first, ...rest] = String(id.name ?? "").trim().split(/\s+/)
      const { result } = await createCustomersWorkflow(c).run({ input: { customersData: [{ email: id.email ?? `${id.provider}.${sha(id.subject).slice(0, 16)}@customers.sedra.invalid`, first_name: first || null, last_name: rest.join(" ") || null, has_account: true, metadata: { sedra_account: true, created_via: id.provider } }] } as any })
      customerId = result[0].id
    }
  }
  if (!authIdentityId) {
    const created = await auth.createAuthIdentities({ provider_identities: [{ provider: id.provider, entity_id: id.subject, user_metadata: { email: id.email, email_verified: id.emailVerified, private_relay: id.privateRelay } }], app_metadata: { customer_id: customerId } } as any)
    authIdentityId = (Array.isArray(created) ? created[0] : created).id
  }
  return { ...mintCustomerToken(c, customerId!, authIdentityId!, id.provider), customer_id: customerId, provider: id.provider.replace(/^sedra_/, "") }
}

export function mintCustomerToken(c: C, customerId: string, authIdentityId: string, provider: string) {
  const { http } = c.resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig
  const token = generateJwtToken(
    { actor_id: customerId, actor_type: "customer", auth_identity_id: authIdentityId, auth_provider: provider, mfa_enabled: false, mfa_challenge_completed_at: null, app_metadata: { customer_id: customerId }, user_metadata: {} },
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

export async function listSignInMethods(c: C, customerId: string) {
  const rows = await identitiesOf(c, customerId)
  return rows.map((r) => ({
    id: r.id, method: String(r.provider).replace(/^sedra_/, ""), label: r.provider === "emailpass" ? "Email and password" : r.provider === "sedra_email" ? "Email code" : r.provider === "sedra_apple" ? "Apple" : r.provider === "sedra_google" ? "Google" : r.provider,
    email: r.user_metadata?.email ?? (String(r.entity_id).includes("@") ? r.entity_id : null), email_verified: r.user_metadata?.email_verified ?? r.provider === "sedra_email", added_at: r.created_at,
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
