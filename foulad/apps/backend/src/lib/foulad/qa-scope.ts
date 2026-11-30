import { AGENT_GOVERNANCE_MODULE } from "../../modules/agent-governance"
import { TENANT_MODULE } from "../../modules/tenant"
import { FouladError } from "./errors"
import { hasTestIdentityFlag, isFlaggedTestBusiness } from "./production-metrics"
import { isTestBusiness } from "./test-business"
import type { Actor } from "./authz"
import { PERMANENT_QA_BUSINESSES as PERMANENT_LIST } from "./onboarding/qa-permanent"

/**
 * QA scope (owner decision 2026-11-30): QA activity stays inside the permanent QA businesses.
 *
 * Root cause this closes: QA sessions were confined to "test businesses" (a qa- handle or settings.test_business),
 * and businesses could be flagged and unflagged. Suites wrote to noqat and arab-backup while they were flagged: QA
 * identities became their owners, invited team members there and seated QA credentials on them (one credential could
 * also hold seats on several businesses at once). The flags changed later, the seats and memberships stayed.
 *
 * The rule, enforced in Core (not only in the suites):
 * - A QA ACTOR is a person in a QA session (QA secret) or carrying the authoritative test-identity flag
 *   ("user".metadata.sedra_qa_identity), unless they act as a platform administrator. Real owners and platform
 *   administrators are unaffected.
 * - A credential issued by a QA actor, or classified as a test credential (foulad_api_client.test_identity), may only
 *   be seated on a PERMANENT QA business: settings.test_business = true AND on PERMANENT_QA_BUSINESSES.
 * - No credential, whoever issues it, may hold seats on both a test business and a non-test business.
 * - A QA actor may not create invitations, connections or credentials on a non-QA business, nor join one through an
 *   invitation (email-bound at sign-in, or by code). For invitations and confinement a QA business is a permanent QA
 *   business, or a flagged business created for QA on purpose (isQaScopedBusiness).
 * - Every refusal is a 403 with details.reason "qa_credential_scope" and an audit row (capability
 *   "qa.scope.refused", status "denied").
 */
type C = any

/**
 * The permanent QA businesses: the one list in onboarding/qa-permanent.ts (qa-shop, qa-market, qa-sedra-app-1 by id).
 * Here a business must ALSO carry settings.test_business; qa-sedra-app-1 is matched by its id or, for the synthetic
 * local seed (a different id), by its handle while flagged.
 */
export const PERMANENT_QA_BUSINESSES: ReadonlyArray<{ handle: string; id?: string }> = PERMANENT_LIST.map(({ handle, id }) => (id ? { handle, id } : { handle }))
export const QA_SCOPE_REASON = "qa_credential_scope"

type TenantLike = { id?: string | null; handle?: string | null; settings?: unknown } | null | undefined

const settingsOf = (t: TenantLike): any => {
  const s = t?.settings
  if (typeof s === "string") {
    try { return JSON.parse(s) } catch { return {} }
  }
  return s ?? {}
}

/** test_business = true AND on the permanent list (by handle, or by the recorded id). */
export function isPermanentQaBusiness(t: TenantLike): boolean {
  if (!t || !isFlaggedTestBusiness(t)) return false
  return PERMANENT_QA_BUSINESSES.some((p) => p.handle === t.handle || (!!p.id && p.id === t.id))
}

/**
 * A QA business: a permanent QA business, or a flagged business created for QA on purpose: by a QA identity through
 * self-service onboarding (settings.onboarding.qa_plan) or by a platform administrator as a test business
 * (settings.qa_created, set at creation only). A business that is merely flagged test_business is not enough: that
 * is how noqat and arab-backup, real businesses, were reached.
 */
export function isQaScopedBusiness(t: TenantLike): boolean {
  if (isPermanentQaBusiness(t)) return true
  const s = settingsOf(t)
  return s?.test_business === true && (s?.onboarding?.qa_plan === true || s?.qa_created === true)
}

/** QA session or flagged test identity, not acting as a platform administrator. */
export async function isQaActor(c: C, actor: Actor | null | undefined): Promise<boolean> {
  if (!actor || actor.type !== "user") return false
  if (actor.qaSession === true) return true
  if (actor.platformAdmin === true) return false
  try {
    return await hasTestIdentityFlag(c, actor.id)
  } catch {
    return false
  }
}

async function auditRefusal(c: C, actor: { type: string; id: string; qaSession?: boolean } | null, tenantId: string | null, what: string, detail: Record<string, unknown>) {
  try {
    await c.resolve(AGENT_GOVERNANCE_MODULE).createAuditLogs({
      actor_type: actor?.type ?? "system", actor_id: actor?.id ?? "sedra", tenant_id: tenantId, capability: "qa.scope.refused", action_class: "sensitive",
      status: "denied", channel: `app${actor?.qaSession ? ".qa" : ""}`, input_redacted: { action: what, ...detail }, result_summary: { reason: QA_SCOPE_REASON }, duration_ms: 0,
    })
  } catch (e: any) {
    c.resolve("logger")?.error?.(`[sedra] QA scope audit failed: ${e?.message ?? e}`)
  }
  c.resolve("logger")?.warn?.(`[sedra] QA scope refused: ${what} on ${tenantId ?? "-"}`)
}

function refusal(what: string) {
  return new FouladError("forbidden", `QA sessions, test identities and test credentials can only ${what} on the permanent QA businesses`, { reason: QA_SCOPE_REASON })
}

async function loadTenants(c: C, ids: string[]) {
  const uniq = [...new Set(ids.filter(Boolean))]
  if (!uniq.length) return []
  return c.resolve(TENANT_MODULE).listTenants({ id: uniq }, { take: uniq.length })
}

/**
 * Seats for a credential: `tenantIds` are the businesses it would hold seats on after the change (existing seats
 * included). Refuses (audited, 403 qa_credential_scope) when a QA actor or a test credential would reach a business
 * outside the permanent QA list, or when the seats would span test and non-test businesses.
 */
export async function assertCredentialSeats(c: C, o: { actor?: Actor | null; client?: { id?: string; test_identity?: boolean | null } | null; tenantIds: string[]; action: string }) {
  const tenants = await loadTenants(c, o.tenantIds)
  const qa = o.client?.test_identity === true || (await isQaActor(c, o.actor))
  const outside = qa ? tenants.filter((t: any) => !isPermanentQaBusiness(t)) : []
  const test = tenants.filter((t: any) => isTestBusiness(t))
  const mixed = test.length > 0 && test.length < tenants.length
  if (!outside.length && !mixed) return
  const bad = outside.length ? outside : tenants.filter((t: any) => !isTestBusiness(t))
  for (const t of bad) await auditRefusal(c, o.actor ?? null, t.id, o.action, { api_client_id: o.client?.id ?? null, qa_actor: qa, spans_test_and_real: mixed })
  throw refusal("hold credentials")
}

/** Invitations, connections and joins by a QA actor: only on a QA business (permanent, or QA-onboarded). */
export async function assertQaActorMayAct(c: C, actor: Actor | null | undefined, tenantOrId: TenantLike | string, action: string) {
  if (!(await isQaActor(c, actor))) return
  const t = typeof tenantOrId === "string" ? (await loadTenants(c, [tenantOrId]))[0] : tenantOrId
  if (t && isQaScopedBusiness(t)) return
  await auditRefusal(c, actor ?? null, t?.id ?? null, action, {})
  throw refusal(action === "invitations.accept" ? "join businesses" : "act")
}

/**
 * The email-bound invitation path at sign-in: invitations a QA identity may NOT accept (non-QA businesses) are
 * skipped and audited (left pending for a real person to redeem by code), never accepted.
 */
export async function partitionInvitationsForQaIdentity(c: C, userId: string, qaIdentity: boolean, invites: any[]) {
  if (!qaIdentity || !invites.length) return { accept: invites, refused: [] as any[] }
  const tenants = await loadTenants(c, invites.map((i) => i.tenant_id))
  const ok = new Set(tenants.filter((t: any) => isQaScopedBusiness(t)).map((t: any) => t.id))
  const accept = invites.filter((i) => ok.has(i.tenant_id))
  const refused = invites.filter((i) => !ok.has(i.tenant_id))
  for (const i of refused) await auditRefusal(c, { type: "user", id: userId }, i.tenant_id, "invitations.accept", { invitation_id: i.id, via: "sign_in_email" })
  return { accept, refused }
}
