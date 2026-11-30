import crypto from "crypto"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { FouladError } from "./errors"
import { AGENT_GOVERNANCE_MODULE } from "../../modules/agent-governance"
import { customerAuthTime, customerEmailProven, methodEmailProven, requireRecentCustomerSignIn } from "./customer-auth"
import { asciiEmail, ilikeExact } from "./identity-policy"
import { sendEmail } from "./email"
import type { Actor } from "./authz"

/**
 * Support-led email recovery for shopper accounts (ADR 0017, owner decision 2026-11-30).
 *
 * A contested address is held by a registered account whose own email nobody proved (a stock email-and-password
 * registration); the person who proves the address has their own account with a placeholder email (the sign-in
 * reported `email_conflict: true`). Recovery moves the address to the claimant:
 *
 * 1. Proof (claimant, self-service): signed in NOW (auth_time within 10 minutes) with a method that proves the address
 *    (an email code, or an authoritative Google/Apple sign-in). They receive a one-time proof code (15 minutes).
 *    A matching email alone never suffices, and nobody can create the proof for them.
 * 2. Recovery (platform administrator, a person in a signed-in app session; never API credentials or MCP): the code
 *    and a reason. Single use; every condition is checked again.
 *
 * Effect: the holder's address becomes a placeholder (nothing else changes; no deletion, no merge, no order moves).
 * If one of the holder's sign-in methods used the address, that method is removed and the holder's customer tokens are
 * revoked (`sedra_tokens_valid_after`). The claimant's placeholder becomes the proven address. Audited with hashed ids;
 * the claimant is emailed and the holder sees an in-account notice.
 */

const C = ContainerRegistrationKeys
const PROOF_TTL_S = 15 * 60
export const hash12 = (id: string) => crypto.createHash("sha256").update(String(id)).digest("hex").slice(0, 12)
const sha = (v: string) => crypto.createHash("sha256").update(v).digest("hex")
const pg = (c: any) => c.resolve(C.PG_CONNECTION)

const memory = new Map<string, { v: string; exp: number }>()
async function put(c: any, key: string, value: any) {
  try { await c.resolve(Modules.CACHE).set(key, value, PROOF_TTL_S); return } catch {}
  memory.set(key, { v: JSON.stringify(value), exp: Date.now() + PROOF_TTL_S * 1000 })
}
async function take(c: any, key: string) {
  try {
    const cache = c.resolve(Modules.CACHE)
    const v = await cache.get(key)
    if (v) { await cache.invalidate(key); return v }
  } catch {}
  const m = memory.get(key)
  memory.delete(key)
  return m && m.exp > Date.now() ? JSON.parse(m.v) : null
}

async function methodsOf(c: any, customerId: string) {
  const { rows } = await pg(c).raw(
    `select pi.id, pi.provider, pi.entity_id, pi.user_metadata, ai.id as auth_identity_id from auth_identity ai
       join provider_identity pi on pi.auth_identity_id = ai.id and pi.deleted_at is null
      where ai.deleted_at is null and ai.app_metadata->>'customer_id' = ?`, [customerId])
  return rows as any[]
}
const methodEmail = (r: any) => String(r.provider === "sedra_email" || r.provider === "emailpass" ? r.entity_id : r.user_metadata?.email ?? "").toLowerCase()
const proves = (r: any, email: string) => methodEmail(r) === email && (r.provider === "sedra_email" || methodEmailProven(r))

/** The registered account holding `email` whose own email is unproven (the holder), or null. */
async function unprovenHolder(c: any, email: string, exceptId: string) {
  const rows = await c.resolve(Modules.CUSTOMER).listCustomers({ email: { $ilike: ilikeExact(email) }, has_account: true }, { take: 5 })
  for (const cu of rows) if (cu.id !== exceptId && !(await customerEmailProven(c, cu))) return cu
  return null
}

/** Step 1 (claimant): a one-time proof code, only for a fresh sign-in with a method that proves the contested address. */
export async function createRecoveryProof(c: any, customerId: string, authContext: { auth_identity_id?: string; auth_provider?: string } | undefined, authorization?: string) {
  requireRecentCustomerSignIn(authorization)
  // The method used for THIS sign-in (the token's auth identity and provider), not merely any linked method.
  const mine = await methodsOf(c, customerId)
  const token = String(authorization ?? "").replace(/^Bearer\s+/i, "")
  const claims: any = (() => { try { return JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) } catch { return {} } })()
  const used = mine.find((r) => r.auth_identity_id === (authContext?.auth_identity_id ?? claims.auth_identity_id) && r.provider === claims.auth_provider)
  const email = used ? methodEmail(used) : ""
  if (!used || !asciiEmail(email) || !proves(used, email)) {
    throw new FouladError("forbidden", "Sign in again with a method that proves the email address (an email code, or Google or Apple with that address)", { reason: "proof_method_required" })
  }
  const [me] = await c.resolve(Modules.CUSTOMER).listCustomers({ id: customerId }, { take: 1 })
  if (!me || !/\.invalid$/i.test(String(me.email ?? ""))) throw new FouladError("conflict", "This account already has its email address", { reason: "nothing_to_recover" })
  const holder = await unprovenHolder(c, email, customerId)
  if (!holder) throw new FouladError("conflict", "No other account holds this email address without proof", { reason: "nothing_to_recover" })
  const code = `sdr_rcv_${crypto.randomBytes(18).toString("base64url")}`
  await put(c, `sedra:recovery:${sha(code)}`, { claimant_id: customerId, holder_id: holder.id, email, method: used.provider, auth_time: customerAuthTime(authorization), issued_at: Date.now() })
  await auditRow(c, { type: "customer", id: customerId }, "customer.email_recovery.proof", { method: used.provider }, { claimant: hash12(customerId), holder: hash12(holder.id) })
  return { proof_code: code, expires_in: PROOF_TTL_S, note: "Give this code to Sedra support. It works once, for 15 minutes." }
}

/** Step 2 (platform administrator, a person): moves the address. Every condition is checked again. */
export async function recoverCustomerEmail(c: any, admin: Actor, proofCode: string, reason: string) {
  if (!admin.platformAdmin || admin.type !== "user" || (admin as any).qaSession || (admin as any).testConfined) throw new FouladError("forbidden", "Platform administrators only")
  const p = await take(c, `sedra:recovery:${sha(String(proofCode))}`)
  if (!p) throw new FouladError("forbidden", "The proof code is invalid, expired or already used. The customer must sign in again and create a new one.", { reason: "proof_required" })
  const customers = c.resolve(Modules.CUSTOMER)
  const [claimant] = await customers.listCustomers({ id: p.claimant_id }, { take: 1 })
  const [holder] = await customers.listCustomers({ id: p.holder_id }, { take: 1 })
  if (!claimant || !holder) throw new FouladError("not_found", "An account in this recovery no longer exists")
  // Re-check: the claimant still has the proving method and a placeholder; the holder still holds the address unproven.
  if (!(await methodsOf(c, claimant.id)).some((r) => r.provider === p.method && proves(r, p.email))) throw new FouladError("conflict", "The claimant's proving sign-in method is gone", { reason: "proof_required" })
  if (!/\.invalid$/i.test(String(claimant.email ?? ""))) throw new FouladError("conflict", "The claimant's account already has an email address", { reason: "nothing_to_recover" })
  if (String(holder.email ?? "").toLowerCase() !== p.email || (await customerEmailProven(c, holder))) throw new FouladError("conflict", "The other account no longer holds this address without proof", { reason: "nothing_to_recover" })

  // The holder's sign-in methods that use the address: removed, and the holder's tokens revoked.
  const holderMethods = (await methodsOf(c, holder.id)).filter((r) => methodEmail(r) === p.email)
  const auth = c.resolve(Modules.AUTH)
  for (const r of holderMethods) {
    const siblings = (await methodsOf(c, holder.id)).filter((x) => x.auth_identity_id === r.auth_identity_id)
    if (siblings.length <= 1) await auth.deleteAuthIdentities([r.auth_identity_id])
    else await auth.deleteProviderIdentities([r.id])
  }
  const now = new Date().toISOString()
  const placeholder = `recovered.${sha(holder.id).slice(0, 16)}@customers.sedra.invalid`
  // Order matters for the unique (email, has_account) index: free the address first, then give it to the claimant.
  await customers.updateCustomers(holder.id, {
    email: placeholder,
    metadata: { ...(holder.metadata ?? {}), ...(holderMethods.length ? { sedra_tokens_valid_after: Math.floor(Date.now() / 1000) } : {}), sedra_account_notice: { kind: "email_recovered", at: now } },
  })
  try {
    const { sedra_email_conflict: _x, ...rest } = claimant.metadata ?? {}
    await customers.updateCustomers(claimant.id, { email: p.email, metadata: { ...rest, sedra_email_recovered_at: now } })
  } catch (e) {
    await customers.updateCustomers(holder.id, { email: holder.email, metadata: holder.metadata ?? {} })
    throw e
  }
  const result = { claimant: hash12(claimant.id), holder: hash12(holder.id), proof_method: p.method, methods_removed: holderMethods.length, sessions_revoked: holderMethods.length > 0, at: now }
  await auditRow(c, admin, "admin.customers.email_recovery", { reason: String(reason).slice(0, 500), proof_method: p.method }, result)
  c.resolve(C.LOGGER)?.info?.(`[sedra] customer email recovery: ${JSON.stringify(result)}`)
  // Notifications: the claimant by email (the proven address); the holder by an in-account notice (its only contact
  // was the recovered address). Email may be unavailable (production email is off): that is recorded, not fatal.
  let claimant_notified: string
  try {
    claimant_notified = await sendEmail(c, { to: p.email, subject: "Your Sedra account email was restored", text: "Sedra support has restored this email address to your account after you proved it. If you did not ask for this, contact Sedra support." })
  } catch { claimant_notified = "not_sent" }
  return { ...result, claimant_notified, holder_notified: "in_account_notice" }
}

async function auditRow(c: any, actor: { type: string; id: string; context?: string }, capability: string, input: unknown, result: unknown) {
  try {
    await c.resolve(AGENT_GOVERNANCE_MODULE).createAuditLogs({ actor_type: actor.type, actor_id: actor.id, tenant_id: null, capability, action_class: "sensitive", status: "success", channel: actor.type === "customer" ? "customer" : "app", input_redacted: input as any, result_summary: result as any, duration_ms: 0 })
  } catch (e: any) {
    c.resolve(C.LOGGER)?.error?.(`[sedra] recovery audit write failed: ${e?.message ?? e}`)
  }
}
