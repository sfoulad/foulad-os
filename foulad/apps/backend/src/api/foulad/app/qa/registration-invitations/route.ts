import crypto from "crypto"
import { z } from "zod"
import { appRoute } from "../../_route"
import { qaReviewer, qaAudit } from "../../../../../lib/foulad/onboarding/qa"
import { ONBOARDING_MODULE } from "../../../../../modules/onboarding"
import { hashInviteCode } from "../../../../../lib/foulad/invites"
import { isTestEmail } from "../../../../../lib/foulad/test-accounts"
import { FouladError } from "../../../../../lib/foulad/errors"

/**
 * POST /sedra/app/qa/registration-invitations { email, count? } — QA reviewer only. Issues email-bound registration
 * invitations for RESERVED QA identities only (qa-sedra-*@example.com), so production acceptance runs can use fresh
 * identities (owner approval 2026-11-29: "test registration invitations for reserved QA identities only"). No code
 * is returned or stored in clear; the invitation applies when that verified email signs in. At most 5 per email,
 * expiring in 7 days. Audited.
 */
const QA_EMAIL = /^qa-sedra-[a-z0-9-]{1,60}@example\.com$/
export const POST = appRoute({ limit: 20, body: z.object({ email: z.string().max(120), count: z.number().int().min(1).max(5).optional() }).strict() }, async (req, b, ctx) => {
  const reviewer = await qaReviewer(req.scope, ctx!.actor)
  const email = b.email.toLowerCase()
  if (!QA_EMAIL.test(email) || !isTestEmail(email)) throw new FouladError("forbidden", "Only reserved QA identities (qa-sedra-*@example.com)", { reason: "qa_identity_only" })
  const s = (req.scope as any).resolve(ONBOARDING_MODULE)
  const existing = await s.listRegistrationInvitations({ email, status: ["pending", "used"] }, { take: 10 })
  const want = b.count ?? 1
  if (existing.length + want > 5) throw new FouladError("conflict", "At most 5 registration invitations per QA identity", { reason: "qa_invitation_limit", existing: existing.length })
  for (let i = 0; i < want; i++) {
    await s.createRegistrationInvitations({ code_hash: hashInviteCode(`SDR-R-${crypto.randomBytes(8).toString("hex").toUpperCase()}`), email, note: "QA acceptance (email-bound; issued by the QA reviewer)", status: "pending", expires_at: new Date(Date.now() + 7 * 864e5), created_by: `qa_reviewer:${reviewer.id}` })
  }
  await qaAudit(req.scope, reviewer.id, null, "qa.registration_invitations.create", { email, count: want })
  return { email, issued: want, total: existing.length + want, applies: "automatically when this verified email signs in" }
})
