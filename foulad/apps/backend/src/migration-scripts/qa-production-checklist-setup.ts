import crypto from "crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ONBOARDING_MODULE } from "../modules/onboarding"
import { hashInviteCode } from "../lib/foulad/invites"
import { isTestEmail } from "../lib/foulad/test-accounts"

/**
 * One-time: email-bound registration invitations for the Platform Admin acceptance checklist (A1-A20) QA identities
 * (owner approval 2026-11-29: test registration invitations for reserved QA identities only). Idempotent; prints
 * no codes; touches nothing else.
 */
const INVITES: Array<[string, number]> = [["qa-sedra-checklist-1@example.com", 4], ["qa-sedra-checklist-2@example.com", 1]]

export default async function qaProductionChecklistSetup({ container }: { container: MedusaContainer }) {
  if (INVITES.some(([e]) => !isTestEmail(e))) throw new Error("refuses non-test identities")
  const s = container.resolve(ONBOARDING_MODULE)
  let created = 0
  for (const [email, count] of INVITES) {
    const existing = await s.listRegistrationInvitations({ email, status: ["pending", "used"] }, { take: 10 })
    for (let n = existing.length; n < count; n++) {
      await s.createRegistrationInvitations({ code_hash: hashInviteCode(`SDR-R-${crypto.randomBytes(8).toString("hex").toUpperCase()}`), email, note: "Platform Admin checklist QA (email-bound)", status: "pending", expires_at: new Date(Date.now() + 30 * 864e5), created_by: "system:qa-production-checklist-setup" })
      created++
    }
  }
  container.resolve("logger").info(`[sedra] QA checklist setup: ${created} email-bound invitation(s)`)
}
