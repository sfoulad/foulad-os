import { Modules } from "@medusajs/framework/utils"
import { TENANT_MODULE } from "../../../modules/tenant"
import { ONBOARDING_MODULE } from "../../../modules/onboarding"
import { AGENT_GOVERNANCE_MODULE } from "../../../modules/agent-governance"
import { FouladError } from "../errors"
import { isTestBusiness } from "../test-business"
import { isTestEmail } from "../test-accounts"
import { resolveTenant } from "../pipeline"
import type { Actor } from "../authz"
import { getPolicy } from "./policy"
import { invitationEvent } from "./invitations"

/**
 * Production QA reviewer: a reserved test identity listed in policy qa_reviewers may review, run expiry for and
 * clean up TEST businesses only. It is not Platform Admin: no real business, policy, plan or merchant is reachable,
 * and every action is audited with actor "qa_reviewer:<user>".
 */
type C = any

export async function qaReviewer(c: C, actor: Actor) {
  if (actor.type !== "user") throw new FouladError("forbidden", "QA reviewers are people", { reason: "qa_reviewer_only" })
  const [u] = await c.resolve(Modules.USER).listUsers({ id: actor.id }, { take: 1 })
  const email = String(u?.email ?? "").toLowerCase()
  const policy = await getPolicy(c)
  if (!isTestEmail(email) || !policy.qa_reviewers.map((x) => x.toLowerCase()).includes(email)) throw new FouladError("forbidden", "Not a QA reviewer", { reason: "qa_reviewer_only" })
  return { ...actor, qaReviewer: true as const, email }
}

/** A test business by id or handle (real businesses look like "not found" to QA reviewers). */
export async function qaTenant(c: C, ref: string) {
  const t = await resolveTenant(c, ref)
  if (!t || !isTestBusiness(t)) throw new FouladError("not_found", "Test business not found")
  return t
}

async function audit(c: C, actorId: string, tenantId: string | null, action: string, detail: unknown) {
  await c.resolve(AGENT_GOVERNANCE_MODULE).createAuditLogs({ actor_type: "user", actor_id: `qa_reviewer:${actorId}`, tenant_id: tenantId, capability: action, action_class: "write", status: "success", channel: "app.qa", input_redacted: detail as any, result_summary: null, duration_ms: 0 }).catch(() => undefined)
}

/**
 * Safe cleanup after QA: every self-service TEST business created by a reserved test identity is suspended (data
 * kept for audit, hidden, cannot transact), and unused QA registration invitations are revoked. Real businesses
 * and anything not created through self-service onboarding are never touched. Invitations are revoked only when asked
 * (revoke_invitations: all unused QA invitations; emails: only those identities' invitations), so QA identities
 * reserved for other testers keep theirs.
 */
export async function qaCleanup(c: C, actor: { id: string }, opts: { dry_run?: boolean; revoke_invitations?: boolean; tenant_ids?: string[]; emails?: string[] } = {}) {
  const tenants = c.resolve(TENANT_MODULE)
  const all = await tenants.listTenants({}, { take: 2000 })
  const targets = all.filter((t: any) => isTestBusiness(t) && t.settings?.onboarding?.self_service === true && t.settings?.onboarding?.qa_plan === true && (!opts.tenant_ids || opts.tenant_ids.includes(t.id)))
  const s = c.resolve(ONBOARDING_MODULE)
  const only = opts.emails?.map((e) => e.toLowerCase())
  const invites = (await s.listRegistrationInvitations({ status: "pending", ...(only ? { email: only } : {}) }, { take: 500 })).filter((i: any) => i.email && isTestEmail(i.email))
  if (!opts.dry_run) {
    for (const t of targets) if (t.status !== "suspended") await tenants.updateTenants({ id: t.id, status: "suspended", settings: { ...(t.settings ?? {}), qa_cleaned_up_at: new Date().toISOString() } })
    if ((opts.revoke_invitations || only) && invites.length) {
      await s.updateRegistrationInvitations(invites.map((i: any) => ({ id: i.id, status: "revoked" })))
      await invitationEvent(c, `qa_reviewer:${actor.id}`, "revoked", { invitation_ids: invites.map((i: any) => i.id), emails: [...new Set(invites.map((i: any) => i.email))] })
    }
    await audit(c, actor.id, null, "qa.cleanup", { businesses: targets.map((t: any) => t.handle), invitations: invites.length })
  }
  return { dry_run: !!opts.dry_run, businesses: targets.map((t: any) => ({ tenant_id: t.id, handle: t.handle, status: opts.dry_run ? t.status : "suspended" })), invitations_revoked: opts.dry_run || !(opts.revoke_invitations || only) ? 0 : invites.length, invitations_pending: invites.length }
}

export { audit as qaAudit }
