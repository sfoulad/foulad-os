import jwt from "jsonwebtoken"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { FouladError } from "./errors"
import { AMR_OF, customerEmailProven, identitiesOf, methodEmailProven, requireRecentCustomerSignIn } from "./customer-auth"

/**
 * Shopper step-up (owner requirement 2026-11-30: "SMS ownership alone must never expose a previous owner's sensitive
 * data. Require additional ownership verification for account recovery, sensitive history and account changes.").
 *
 * Every Sedra customer token carries `sedra_amr`, the method of the sign-in that minted it (next to `auth_time`):
 *   "email_code" | "google" | "apple" | "phone" | "emailpass"
 * The names and meanings are stable (phone OTP, #80, reuses them; ADR 0017). The claim is never trusted alone: the
 * gate checks it against the token's auth identity in the database. Stock Medusa tokens (refresh, email-and-password
 * login) carry neither claim and never pass the gate.
 *
 * A STRONG method is a proven non-phone method: an email code, Google or Apple with a proven email, or email and
 * password whose address is the account's own, proven address.
 */
export type Amr = "email_code" | "google" | "apple" | "phone" | "emailpass"
const PROVIDER_OF: Record<Amr, string> = { email_code: "sedra_email", google: "sedra_google", apple: "sedra_apple", phone: "sedra_phone", emailpass: "emailpass" }
type C = any

const claimsOf = (authorization?: string): any => jwt.decode(String(authorization ?? "").replace(/^Bearer\s+/i, "")) ?? {}

async function customerOf(c: C, customerId: string) {
  const [cu] = await c.resolve(Modules.CUSTOMER).listCustomers({ id: customerId }, { take: 1 })
  return cu ?? null
}

/** Whether a stored sign-in method is strong (see above). */
export async function strongMethod(c: C, row: any, customer: any) {
  if (row.provider === "sedra_email") return true
  if (row.provider === "sedra_google" || row.provider === "sedra_apple") return methodEmailProven(row)
  if (row.provider === "emailpass") return String(row.entity_id).toLowerCase() === String(customer?.email ?? "").toLowerCase() && !!customer && (await customerEmailProven(c, customer))
  return false
}

/** The strong method kinds this account has (what a step-up can use). */
export async function strongMethodKinds(c: C, customerId: string) {
  const customer = await customerOf(c, customerId)
  const out = new Set<string>()
  for (const r of await identitiesOf(c, customerId)) if (await strongMethod(c, r, customer)) out.add(AMR_OF[r.provider])
  return [...out].sort()
}

const stepUpRequired = (methods: string[]) =>
  new FouladError("forbidden", "Confirm it's you with another sign-in method to continue", { reason: "step_up_required", methods }, {
    en: methods.length ? "For your security, sign in again with your email, Google or Apple to continue." : "For your security, this needs a sign-in with your email, Google or Apple. Contact Sedra support.",
    ar: methods.length ? "لحمايتك، سجّل الدخول مرة أخرى بالبريد الإلكتروني أو Google أو Apple للمتابعة." : "لحمايتك، يتطلب ذلك تسجيل الدخول بالبريد الإلكتروني أو Google أو Apple. تواصل مع دعم سدرة.",
  })

/** The sign-in method of this session, verified against the token's auth identity (null when unknown). */
async function sessionMethod(c: C, customerId: string, authorization?: string) {
  const claims = claimsOf(authorization)
  const amr = claims.sedra_amr as Amr | undefined
  const rows = (await identitiesOf(c, customerId)).filter((r) => r.auth_identity_id === claims.auth_identity_id)
  const row = amr && PROVIDER_OF[amr] ? rows.find((r) => r.provider === PROVIDER_OF[amr]) : null
  return { amr: row ? amr! : null, row: row ?? null, rows }
}

/**
 * The gate for account changes, links and recovery: signed in within the last 10 minutes (403 recent_auth_required)
 * with a STRONG method (403 step_up_required, `methods` lists the strong methods this account can use).
 */
export async function requireStrongRecentSignIn(c: C, customerId: string, authorization?: string) {
  requireRecentCustomerSignIn(authorization)
  const s = await sessionMethod(c, customerId, authorization)
  if (!s.row || !(await strongMethod(c, s.row, await customerOf(c, customerId)))) throw stepUpRequired(await strongMethodKinds(c, customerId))
}

/**
 * The gate for sensitive history (orders, reservations, addresses, data export): a PHONE session (verified against
 * its auth identity) sees it only for history created after that phone method was added to the account; older
 * history needs a strong, recent sign-in. Other sessions are unaffected.
 */
export async function requireStepUpForPriorHistory(c: C, customerId: string, authorization?: string) {
  const claims = claimsOf(authorization)
  if (!claims.auth_identity_id) return
  const rows = (await identitiesOf(c, customerId)).filter((r) => r.auth_identity_id === claims.auth_identity_id)
  const phone = rows.find((r) => r.provider === "sedra_phone")
  if (!phone) return
  if (!(await hasHistoryBefore(c, customerId, new Date(phone.created_at)))) return
  await requireStrongRecentSignIn(c, customerId, authorization)
}

/** Orders, saved addresses or reservations of this customer created before `t`. */
async function hasHistoryBefore(c: C, customerId: string, t: Date) {
  const { rows } = await c.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(
    `/* sedra_prior_history */ select 1 from "order" where customer_id = ? and deleted_at is null and created_at < ?
      union all select 1 from customer_address where customer_id = ? and deleted_at is null and created_at < ?
      union all select 1 from foulad_booking where customer_id = ? and deleted_at is null and created_at < ?
      limit 1`, [customerId, t, customerId, t, customerId, t])
  return (rows as any[]).length > 0
}
