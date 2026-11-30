import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { FouladError } from "../errors"
import { AGENT_GOVERNANCE_MODULE } from "../../../modules/agent-governance"
import * as Auth from "../customer-auth"
import * as AppAuth from "../app-auth"
import { PHONE_PROVIDER, SECOND_FACTOR_PROVIDERS, otherVerifiedMethods } from "./identity"
import { AMR_OF_PROVIDER, requireStrongRecentSignIn, requireStrongSignIn, sessionAmr, stepUpMethods, stepUpRequired, tokenClaims, type StepUpCtx } from "../step-up"

/**
 * Second-factor gate for phone sessions (owner decision 2026-11-30, ADR 0018 section 8): owning an SMS number must
 * NEVER expose a previous owner's data, because carriers reassign numbers.
 *
 * A "phone session" is a customer session established with the phone sign-in method (whatever else the account has).
 * It sees only what was created since its ownership anchor:
 * - by default the session's own sign-in (`auth_time`): what the person did in this session;
 * - after a step-up with a second proven method (email code, Google, Apple: POST /sedra/customer/account/step-up),
 *   the time that method was linked to the account (`sf_since` in the token). The holder of that method has owned
 *   the account at least since then. A method added in this phone session therefore unlocks nothing older.
 * An account created after the anchor shows everything (all of it was created by this person).
 *
 * Purposes (requireSecondFactorFor):
 * - "history": order details, addresses, bookings, wishlist, saved cart, invoices. Lists are filtered to the visible
 *   window (filterVisible); a single older item is refused;
 * - "change": email, name, adding or removing sign-in methods, editing older addresses, claiming orders. Needs a
 *   step-up (the shared gate requireStrongRecentSignIn, lib/foulad/step-up.ts);
 * - "delete" and "export": need a step-up AND an anchor that covers the whole account (otherwise support, #76).
 * Account recovery by phone is refused separately (dormant numbers, identity.ts); support-led recovery is #76.
 * Sessions established with an email code, Google or Apple are not phone sessions and are not limited here.
 */
type C = any
type Req = { scope: C; headers: Record<string, any>; auth_context?: any }
export type Purpose = "history" | "change" | "delete" | "export"
const SKEW_S = 60
const ctxOf = (req: Req, customerId: string): StepUpCtx => ({ scope: req.scope, headers: req.headers, auth_context: req.auth_context, customerId })
const claims = (req: Req) => tokenClaims(req.headers)

export type PhoneSessionView = { phone: boolean; since: number | null; stepped_up: boolean }

/**
 * Whether this session started with a phone code, and from when its data is visible (null: everything). A phone
 * session has `sedra_amr: "phone"`; after a step-up the token carries the stepped-up method's amr and `sf_since`.
 */
/** The anchor of the sign-in method behind this session (a method linked from a phone session), or null. */
async function methodAnchor(req: Req, authIdentityId?: string | null) {
  if (!authIdentityId) return null
  const ai = await req.scope.resolve(Modules.AUTH).retrieveAuthIdentity(authIdentityId, { relations: ["provider_identities"] }).catch(() => null)
  const anchors = (ai?.provider_identities ?? []).map((p: any) => Auth.anchorOf(p)).filter((a: any) => a !== null) as number[]
  return anchors.length ? Math.min(...anchors) : null
}

export async function phoneSessionView(req: Req, customerId: string): Promise<PhoneSessionView> {
  const t = claims(req)
  let sf = Number(t.sf_since)
  // A method linked from a phone session stays anchored even if a token lacks the claim (older tokens, cookies).
  if (!(Number.isFinite(sf) && sf > 0)) sf = Number(await methodAnchor(req, req.auth_context?.auth_identity_id ?? t.auth_identity_id))
  const steppedUp = Number.isFinite(sf) && sf > 0
  if (!steppedUp && (await sessionAmr(ctxOf(req, customerId))) !== "phone") return { phone: false, since: null, stepped_up: false }
  const at = Number(t.auth_time)
  // Without a readable sign-in time, only data created from now on is visible.
  const since = steppedUp ? sf : Number.isFinite(at) && at > 0 ? at : Math.floor(Date.now() / 1000)
  const cu = await req.scope.resolve(Modules.CUSTOMER).retrieveCustomer(customerId).catch(() => null)
  const created = cu?.created_at ? Math.floor(new Date(cu.created_at).getTime() / 1000) : Infinity
  return { phone: true, since: created >= since - SKEW_S ? null : since, stepped_up: steppedUp }
}

/**
 * The reusable gate (owner item 6), built on the shared step-up gate (lib/foulad/step-up.ts, #77's API):
 * - "history": returns the visibility window (null: everything) for the caller to filter; never throws;
 * - "change": requireStrongRecentSignIn (a phone session must step up first);
 * - "delete" / "export": a strong session AND a window that covers the whole account.
 * Errors: 403 `step_up_required` with `methods`.
 */
export async function requireSecondFactorFor(req: Req, customerId: string, purpose: Purpose): Promise<number | null> {
  const v = await phoneSessionView(req, customerId)
  if (purpose === "history") return v.phone ? v.since : null
  // Changes: a strong session (a phone session steps up first). Deletion and export: also a sign-in in the last
  // 10 minutes.
  if (purpose === "change") await requireStrongSignIn(ctxOf(req, customerId))
  else await requireStrongRecentSignIn(ctxOf(req, customerId))
  if ((purpose === "delete" || purpose === "export") && v.phone && v.since !== null) throw stepUpRequired(["support"], { purpose })
  return v.phone ? v.since : null
}

/** 403 step_up_required for one older item (history window). */
export const secondFactorRequired = (purpose: Purpose) => stepUpRequired(["email_code", "google", "apple", "support"], { purpose, prompts: ["add_email"] })

const epoch = (d: any) => (d ? Math.floor(new Date(d).getTime() / 1000) : 0)
/** Keeps rows created at or after `since` (seconds). */
export function filterVisible<T>(rows: T[], since: number | null, at: (r: T) => any = (r: any) => r.created_at): T[] {
  return since === null ? rows : rows.filter((r) => epoch(at(r)) >= since - SKEW_S)
}
/** Refuses a single item created before `since`. */
export function assertVisible(createdAt: any, since: number | null, purpose: Purpose = "history") {
  if (since !== null && epoch(createdAt) < since - SKEW_S) throw secondFactorRequired(purpose)
}

/** created_at of rows of one of the account tables (addresses, bookings), for items whose view has no timestamp. */
export async function createdAtOf(c: C, table: "customer_address" | "foulad_booking", ids: string[]) {
  if (!ids.length) return new Map<string, any>()
  const { rows } = await c.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(`select id, created_at from ${table} where id in (${ids.map(() => "?").join(",")})`, ids)
  return new Map<string, any>(rows.map((r: any) => [r.id, r.created_at]))
}

export { SECOND_FACTOR_PROVIDERS }
const stepUpMethodsOf = (c: C, customerId: string) => stepUpMethods({ scope: c, headers: {}, customerId })

/* ---------------------------------------------------------------- step-up (POST /sedra/customer/account/step-up) */

export type StepUpInput =
  | { method: "email"; email: string; code?: string | null; locale?: "en" | "ar" }
  | { method: "google" | "apple"; id_token: string; nonce?: string | null }

const sec = (d: any) => Math.floor(new Date(d ?? Date.now()).getTime() / 1000)

async function audit(c: C, customerId: string, capability: string, status: "success" | "denied", detail: Record<string, unknown>) {
  try {
    await c.resolve(AGENT_GOVERNANCE_MODULE).createAuditLogs({ actor_type: "customer", actor_id: customerId, tenant_id: null, capability, action_class: "sensitive", status, channel: "customer", input_redacted: detail as any, result_summary: null, duration_ms: 0 })
  } catch {}
}

/**
 * Proves a second method in a phone session and returns a new token with `sf_since` = when that method was linked to
 * the account. A method that already belongs to the account unlocks everything since it was linked. When the account
 * has no second method yet, this links the first one (an email code, Google or Apple), after checking that no other
 * account holds it (409 identity_in_use / email_in_use, never a merge); `sf_since` is then now, so nothing older is
 * unlocked. Adding a further method when the account already has one needs a step-up with an existing one first.
 */
export async function stepUp(c: C, req: Req, customerId: string, input: StepUpInput, ip?: string | null) {
  const v = await phoneSessionView(req, customerId)
  if (!v.phone || v.stepped_up) throw new FouladError("conflict", "This session does not need a step-up", { reason: "not_a_phone_session" })
  const auth = c.resolve(Modules.AUTH)
  if (input.method === "email" && !input.code) {
    return { ...(await Auth.startEmailSignIn(c, input.email, input.locale ?? "en", null, "cust", ip ?? null)), step: "code_sent" }
  }
  let provider: string, subject: string, email: string | null = null, emailVerified = false, emailAuthoritative = false, privateRelay = false
  if (input.method === "email") {
    email = (await Auth.consumeEmailCode(c, input.email, String(input.code), "cust", ip ?? null)).email
    provider = "sedra_email"; subject = email; emailVerified = true; emailAuthoritative = true
  } else {
    const id = input.method === "google" ? await AppAuth.verifyGoogle(input.id_token, input.nonce ?? undefined) : await AppAuth.verifyApple(input.id_token, input.nonce ?? undefined, null)
    provider = `sedra_${input.method}`; subject = id.subject; email = id.email ?? null; emailVerified = !!id.emailVerified; emailAuthoritative = (id as any).emailAuthoritative === true; privateRelay = !!id.privateRelay
  }
  const [pi] = await auth.listProviderIdentities({ provider, entity_id: subject }, { take: 1 })
  let linkedAt: number
  if (pi) {
    const ai = await auth.retrieveAuthIdentity(pi.auth_identity_id)
    if (ai.app_metadata?.customer_id !== customerId) {
      await audit(c, customerId, "customer.step_up.refused", "denied", { method: input.method, reason: "identity_in_use" })
      throw new FouladError("conflict", "This sign-in method already belongs to another Sedra account", { reason: "identity_in_use" })
    }
    // An anchored method (itself added from a phone session) never shows more than its anchor; only a method that
    // existed before (no anchor) unlocks the history since it was linked.
    linkedAt = Auth.anchorOf(pi) ?? sec(pi.created_at)
  } else {
    // Adding a further method when the account already has one needs a step-up with an existing one first.
    if ((await otherVerifiedMethods(c, customerId)) > 0) throw stepUpRequired(await stepUpMethodsOf(c, customerId), { purpose: "change" })
    if (email && emailVerified) {
      // Another account that holds this address (proven or not) is never joined: 409, as ADR 0017 / #77.
      const others = await c.resolve(Modules.CUSTOMER).listCustomers({ email, has_account: true }, { take: 2 })
      if (others.some((x: any) => x.id !== customerId)) {
        await audit(c, customerId, "customer.step_up.refused", "denied", { method: input.method, reason: "email_in_use" })
        throw new FouladError("conflict", "This email already belongs to another Sedra account", { reason: "email_in_use" })
      }
    }
    // Linked from a phone session: a permanent anchor (now). Signing in with it later still shows nothing older.
    linkedAt = Math.floor(Date.now() / 1000)
    await Auth.signInIdentity(c, { provider, subject, email, emailVerified, emailAuthoritative, privateRelay, anchorSince: linkedAt }, customerId)
    await audit(c, customerId, "customer.sign_in_methods.link", "success", { provider, via: "phone_step_up" })
  }
  await audit(c, customerId, "customer.step_up", "success", { method: input.method, sf_since: linkedAt })
  const t = claims(req)
  // The stepped-up token: a fresh strong sign-in (amr of the proven method, auth_time now) whose history window
  // starts when that method was linked to the account (sf_since).
  const out = Auth.mintCustomerToken(c, customerId, req.auth_context?.auth_identity_id ?? t.auth_identity_id, PHONE_PROVIDER, { sf_since: linkedAt, sedra_amr: AMR_OF_PROVIDER[provider] })
  return { ...out, customer_id: customerId, step: "stepped_up", sf_since: linkedAt }
}
