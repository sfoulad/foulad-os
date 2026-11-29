import crypto from "crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { BUSINESS_MODULE } from "../modules/business"
import { ONBOARDING_MODULE } from "../modules/onboarding"
import { AGENT_GOVERNANCE_MODULE } from "../modules/agent-governance"
import { hashInviteCode } from "../lib/foulad/invites"
import { isTestEmail } from "../lib/foulad/test-accounts"
import { getPolicy, invalidatePolicy } from "../lib/foulad/onboarding/policy"

/**
 * One-time production QA setup (owner approval 2026-11-29: "test registration invitations for reserved QA identities
 * only", "isolated QA businesses in production", "Edge ... within the available free allowance").
 * Idempotent. Touches only: an INTERNAL-TEST plan (never offerable), QA policy keys, the Edge budget cap, and
 * email-bound registration invitations for reserved test emails. No merchant, customer or commercial plan is
 * changed, nobody gets Platform Admin, and no invitation code is printed (email-bound invitations apply on sign-in).
 */
/** Reserved QA identities and how many registration invitations each gets (owner-1 proves multiple businesses). */
const QA_INVITES: Array<[string, number]> = [
  ["qa-sedra-owner-1@example.com", 2], ["qa-sedra-owner-2@example.com", 1],
  ["qa-sedra-app-onboarding-1@example.com", 1], ["qa-sedra-app-onboarding-2@example.com", 1], ["qa-sedra-app-onboarding-3@example.com", 1],
]
const QA_EMAILS = QA_INVITES.map(([e]) => e)
const QA_REVIEWER = "qa-sedra-reviewer@example.com"
// Edge free allowance is 500 credits; cap QA at 300 units (30 lookups) per month and 10 lookups per day.
const EDGE_CAP = { providers: ["sijilat_direct", "edge_bh", "manual"], daily_limit: 10, monthly_unit_budget: 300 }

export default async function qaProductionSetup({ container }: { container: MedusaContainer }) {
  const logger = container.resolve("logger")
  if ([...QA_EMAILS, QA_REVIEWER].some((e) => !isTestEmail(e))) throw new Error("QA setup refuses non-test identities")
  const plans = container.resolve(BUSINESS_MODULE)
  const [existing] = await plans.listPlans({ code: "qa-test" }, { take: 1 })
  if (!existing) {
    await plans.createPlans({
      code: "qa-test", version: 1, name: "QA test plan (internal)", description: "Production QA businesses only. Never offered to merchants.",
      status: "active", is_default: false, classification: "internal_test", display_name: "QA test", prices: null,
      entitlements: { modules: { "commerce.physical": true, reservations: true }, features: { website_publishing: true }, limits: { staff: 3, locations: 2, media_storage_mb: 100 } },
    })
  }
  const s = container.resolve(ONBOARDING_MODULE)
  const policy: any = await getPolicy(container)
  const want: Record<string, unknown> = {
    qa_plan_code: "qa-test", qa_business_limit: 3, qa_reviewers: [QA_REVIEWER],
    registry_providers: { ...(policy.registry_providers ?? {}), bh_sijilat: EDGE_CAP },
  }
  for (const [key, value] of Object.entries(want)) {
    const [row] = await s.listOnboardingSettings({ key }, { take: 1 })
    const previous = row ? row.value?.value ?? null : policy[key] ?? null
    if (row) await s.updateOnboardingSettings({ id: row.id, value: { value }, updated_by: "system:qa-production-setup" })
    else await s.createOnboardingSettings({ key, value: { value }, updated_by: "system:qa-production-setup" })
    await s.createOnboardingSettingRevisions({ key, value: { value }, previous: { value: previous }, changed_by: "system:qa-production-setup", reason: "Owner-approved production QA (2026-11-29)" })
  }
  invalidatePolicy()
  let created = 0
  for (const [email, count] of QA_INVITES) {
    const existing = await s.listRegistrationInvitations({ email, status: ["pending", "used"] }, { take: 10 })
    for (let n = existing.length; n < count; n++) {
    const code = `SDR-R-${crypto.randomBytes(8).toString("hex").toUpperCase()}`
    await s.createRegistrationInvitations({ code_hash: hashInviteCode(code), email, note: "Production QA (email-bound; applies on sign-in)", status: "pending", expires_at: new Date(Date.now() + 30 * 864e5), created_by: "system:qa-production-setup" })
    created++
    }
  }
  await container.resolve(AGENT_GOVERNANCE_MODULE).createAuditLogs({ actor_type: "system", actor_id: "qa-production-setup", tenant_id: null, capability: "qa.production.setup", action_class: "write", status: "success", channel: "migration", input_redacted: { emails: QA_EMAILS.length, reviewer: QA_REVIEWER, plan: "qa-test", edge_cap: EDGE_CAP } as any, result_summary: { invitations_created: created } as any, duration_ms: 0 }).catch(() => undefined)
  logger.info(`[sedra] QA production setup: plan qa-test, QA policy, Edge cap ${EDGE_CAP.monthly_unit_budget} units/month, ${created} email-bound invitation(s)`)
}
