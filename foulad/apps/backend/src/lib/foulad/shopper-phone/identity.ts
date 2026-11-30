import crypto from "crypto"
import jwt from "jsonwebtoken"
import { Modules } from "@medusajs/framework/utils"
import { createCustomersWorkflow } from "@medusajs/medusa/core-flows"
import { AGENT_GOVERNANCE_MODULE } from "../../../modules/agent-governance"
import { FouladError } from "../errors"
import { mintCustomerToken } from "../customer-auth"
import { maskPhone } from "../redact"

/**
 * Shopper phone identities and linking (ADR 0018, following the linking principles of ADR 0017):
 * - The verified number in E.164 is the identity: a "sedra_phone" sign-in method whose entity_id is the number
 *   (methods created before this change are keyed by the Firebase uid and are still found, never re-keyed). Each
 *   sign-in records the verification on it as customer-auth.ts reads it (methodPhoneVerified): phone_e164,
 *   phone_verified_at, phone_production (real SMS was live) and phone_test_number.
 *   The (provider, entity_id) unique index means one number belongs to at most one account.
 * - A phone sign-in never joins an account by anything else (no email, no name). A number reaches only the account
 *   that already holds it, or a new account.
 * - Linking a number to an existing account happens only from a signed-in session with a recent sign-in, plus the
 *   fresh SMS proof: the person proves both. A number held by another account is refused (`phone_in_use`), so
 *   nothing is merged and no order changes account.
 * - Recycled numbers (a carrier reassigns a number after it went unused): a number whose method was not verified for
 *   `recycle_after_days` is "dormant". Signing in with a dormant number asks the person first
 *   (`phone_reassignment_check`): continue into the existing account, or start a new one. An account that also has
 *   another sign-in method cannot be entered with a dormant number (`phone_step_up_required`: sign in with the other
 *   method, then verify the number again from the account). Starting a new account, or linking a dormant number to
 *   another signed-in account, retires the number from the old account; that account keeps its orders, addresses
 *   and other methods.
 * - Every link, refusal, move and creation is audited (foulad_audit_log, masked number only).
 */
type C = any
export const PHONE_PROVIDER = "sedra_phone"
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex")
export type PhoneProof = { e164: string; country: string | null; firebase_uid: string | null; test_number: boolean; production: boolean }
export type Choice = "continue" | "new_account"

async function audit(c: C, actor: string | null, capability: string, status: "success" | "denied", detail: Record<string, unknown>) {
  try {
    await c.resolve(AGENT_GOVERNANCE_MODULE).createAuditLogs({ actor_type: "customer", actor_id: actor ?? "anonymous", tenant_id: null, capability, action_class: "sensitive", status, channel: "customer", input_redacted: detail as any, result_summary: null, duration_ms: 0 })
  } catch (e: any) { c.resolve("logger")?.error?.(`[sedra] phone audit write failed: ${e?.message ?? e}`) }
}

/** The sign-in method holding this number, with its account (customer id), or null. */
export async function findPhoneMethod(c: C, proof: Pick<PhoneProof, "e164" | "firebase_uid">) {
  const auth = c.resolve(Modules.AUTH)
  let [pi] = await auth.listProviderIdentities({ provider: PHONE_PROVIDER, entity_id: proof.e164 }, { take: 1 })
  // Methods created before ADR 0018 are keyed by the Firebase uid (one Firebase phone user per number).
  if (!pi && proof.firebase_uid) [pi] = await auth.listProviderIdentities({ provider: PHONE_PROVIDER, entity_id: proof.firebase_uid }, { take: 1 })
  if (!pi) return null
  const ai = await auth.retrieveAuthIdentity(pi.auth_identity_id, { relations: ["provider_identities"] })
  return { pi, ai, customer_id: (ai.app_metadata?.customer_id as string) ?? null, siblings: (ai.provider_identities ?? []).length }
}

/** Sign-in methods of an account other than its phone (any of them proves the person in a step-up). */
async function otherMethods(c: C, customerId: string) {
  const auth = c.resolve(Modules.AUTH)
  const ais = await auth.listAuthIdentities({ app_metadata: { customer_id: customerId } } as any, { relations: ["provider_identities"], take: 50 }).catch(() => [])
  return ais.flatMap((a: any) => a.provider_identities ?? []).filter((p: any) => p.provider !== PHONE_PROVIDER).length
}

const lastVerified = (pi: any) => Date.parse(pi.user_metadata?.phone_verified_at ?? pi.created_at ?? 0) || 0
export const isDormant = (pi: any, recycleAfterDays: number, now = Date.now()) => now - lastVerified(pi) > recycleAfterDays * 86_400_000

const meta = (proof: PhoneProof, prev?: any) => ({
  ...(prev ?? {}), phone_e164: proof.e164, phone_country: proof.country ?? prev?.phone_country ?? null, firebase_uid: proof.firebase_uid ?? prev?.firebase_uid ?? null,
  phone_verified_at: new Date().toISOString(), phone_first_verified_at: prev?.phone_first_verified_at ?? new Date().toISOString(),
  phone_production: proof.production && !proof.test_number, phone_test_number: proof.test_number,
})

async function refresh(c: C, pi: any, proof: PhoneProof) {
  await c.resolve(Modules.AUTH).updateProviderIdentities([{ id: pi.id, user_metadata: meta(proof, pi.user_metadata) }])
}

/** Removes the number from its current account (recycled number). The account and its orders stay untouched. */
async function retire(c: C, found: NonNullable<Awaited<ReturnType<typeof findPhoneMethod>>>, proof: PhoneProof, by: string | null, why: string) {
  const auth = c.resolve(Modules.AUTH)
  if (found.siblings <= 1) await auth.deleteAuthIdentities([found.ai.id])
  else await auth.deleteProviderIdentities([found.pi.id])
  await audit(c, by, "customer.phone.retired", "success", { phone: maskPhone(proof.e164), from_customer_id: found.customer_id, reason: why, phone_verified_at: found.pi.user_metadata?.phone_verified_at ?? null })
}

async function newCustomer(c: C, proof: PhoneProof) {
  const { result } = await createCustomersWorkflow(c).run({ input: { customersData: [{ email: `phone.${sha(proof.e164).slice(0, 16)}.${crypto.randomBytes(3).toString("hex")}@customers.sedra.invalid`, first_name: null, last_name: null, has_account: true, metadata: { sedra_account: true, created_via: PHONE_PROVIDER } }] } as any })
  return result[0].id as string
}

async function attach(c: C, customerId: string, proof: PhoneProof) {
  const auth = c.resolve(Modules.AUTH)
  try {
    const created = await auth.createAuthIdentities({ provider_identities: [{ provider: PHONE_PROVIDER, entity_id: proof.e164, user_metadata: meta(proof) }], app_metadata: { customer_id: customerId } } as any)
    return (Array.isArray(created) ? created[0] : created).id as string
  } catch (e) {
    // Lost a race for the same number (unique (entity_id, provider)): the caller re-reads and decides again.
    if (await findPhoneMethod(c, proof)) throw new FouladError("conflict", "This number was just registered. Try again.", { reason: "phone_race" })
    throw e
  }
}

const token = (c: C, customerId: string, authIdentityId: string) => mintCustomerToken(c, customerId, authIdentityId, PHONE_PROVIDER)

/**
 * Signs in with a verified number (no session) or links it to the signed-in account (`linkTo`, after the caller
 * checked a recent sign-in). Returns a customer token for the account reached.
 */
export async function phoneSignIn(c: C, proof: PhoneProof, opts: { linkTo?: string | null; choice?: Choice | null; recycleAfterDays: number }) {
  const found = await findPhoneMethod(c, proof)
  const masked = maskPhone(proof.e164)

  if (opts.linkTo) {
    const me = opts.linkTo
    if (found && found.customer_id === me) {
      await refresh(c, found.pi, proof)
      return { ...token(c, me, found.ai.id), customer_id: me, outcome: "already_linked" as const }
    }
    if (found && found.customer_id && found.customer_id !== me) {
      if (!isDormant(found.pi, opts.recycleAfterDays)) {
        await audit(c, me, "customer.phone.link_refused", "denied", { phone: masked, reason: "phone_in_use" })
        throw new FouladError("conflict", "This number is already used by another Sedra account", { reason: "phone_in_use" })
      }
      await retire(c, found, proof, me, "linked_by_new_holder_after_dormancy")
    }
    // One number per account: a new verified number replaces the previous one.
    const auth = c.resolve(Modules.AUTH)
    const mine = await auth.listAuthIdentities({ app_metadata: { customer_id: me } } as any, { relations: ["provider_identities"], take: 50 }).catch(() => [])
    for (const a of mine) for (const p of a.provider_identities ?? []) if (p.provider === PHONE_PROVIDER) {
      if ((a.provider_identities ?? []).length <= 1) await auth.deleteAuthIdentities([a.id]); else await auth.deleteProviderIdentities([p.id])
      await audit(c, me, "customer.phone.replaced", "success", { from: maskPhone(p.user_metadata?.phone_e164 ?? p.entity_id), to: masked })
    }
    const aiId = await attach(c, me, proof)
    await audit(c, me, "customer.phone.linked", "success", { phone: masked, country: proof.country, test_number: proof.test_number })
    return { ...token(c, me, aiId), customer_id: me, outcome: "linked" as const }
  }

  if (found && found.customer_id) {
    if (isDormant(found.pi, opts.recycleAfterDays)) {
      const others = await otherMethods(c, found.customer_id)
      if (opts.choice === "new_account") {
        await retire(c, found, proof, null, "new_holder_started_new_account")
        const id = await newCustomer(c, proof)
        const aiId = await attach(c, id, proof)
        await audit(c, id, "customer.phone.account_created", "success", { phone: masked, country: proof.country, after_recycling: true })
        return { ...token(c, id, aiId), customer_id: id, outcome: "created" as const }
      }
      if (others > 0) {
        await audit(c, found.customer_id, "customer.phone.step_up_required", "denied", { phone: masked })
        throw new FouladError("conflict", "Sign in with your other method, then verify this number again from your account", { reason: "phone_step_up_required", choices: ["new_account"] })
      }
      if (opts.choice !== "continue") {
        throw new FouladError("conflict", "This number has not been used for a while. Is this your account?", { reason: "phone_reassignment_check", choices: ["continue", "new_account"] })
      }
      await audit(c, found.customer_id, "customer.phone.dormant_continue", "success", { phone: masked })
    }
    await refresh(c, found.pi, proof)
    return { ...token(c, found.customer_id, found.ai.id), customer_id: found.customer_id, outcome: "signed_in" as const }
  }

  const id = await newCustomer(c, proof)
  const aiId = await attach(c, id, proof)
  await audit(c, id, "customer.phone.account_created", "success", { phone: masked, country: proof.country, test_number: proof.test_number })
  return { ...token(c, id, aiId), customer_id: id, outcome: "created" as const }
}

/**
 * A recent sign-in (default 10 minutes) from the customer token's `auth_time` claim, as the linking policy requires
 * (ADR 0017 rule 5). The token was already verified by the authenticate middleware; this only reads the claim.
 * Tokens without the claim count as not recent.
 */
export function requireRecentSignIn(authorization: string | undefined, maxMinutes = 10) {
  const raw = String(authorization ?? "").replace(/^Bearer\s+/i, "")
  const claims: any = raw ? jwt.decode(raw) : null
  const t = Number(claims?.auth_time)
  if (!Number.isFinite(t) || Date.now() / 1000 - t > maxMinutes * 60) {
    throw new FouladError("forbidden", "Please sign in again, then add your mobile number", { reason: "recent_auth_required", max_age_minutes: maxMinutes })
  }
}
