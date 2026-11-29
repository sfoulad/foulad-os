import { z } from "zod"
import { defineCapability } from "../registry"
import { readiness } from "../onboarding/readiness"
import { verificationView } from "../onboarding/verification"

/**
 * Business setup for AI assistants (read-only): launch readiness and verification status. Phone verification,
 * identity and authority, documents, legal declarations, verification decisions and registration policy are
 * human-only and are not capabilities (see mcp-coverage.ts HUMAN_ONLY_ONBOARDING).
 */
defineCapability({
  name: "business.setup.status",
  title: "Setup checklist and launch readiness",
  description: "The business's setup checklist derived from its actual configuration (products or services, website, locations, payment methods, verification, publishing), whether it can accept orders, payments and reservations now, and the next recommended steps.",
  action: "read", scope: "operations:read", minRole: "viewer", tenantScoped: true,
  input: z.object({}).strict(),
  handler: async (ctx) => readiness(ctx.container, ctx.tenantId!),
})

defineCapability({
  name: "business.verification.status",
  title: "Business verification status",
  description: "The business's verification status, which checks passed, which document TYPES are still needed (never document contents or links), and whether new sales are allowed. Completing verification is done by the owner in the Sedra app.",
  action: "read", scope: "operations:read", minRole: "viewer", tenantScoped: true,
  input: z.object({}).strict(),
  handler: async (ctx) => {
    const v = await verificationView(ctx.container, ctx.tenantId!)
    return {
      status: v.status, country: v.country, licence_type: v.licence_type, checks: v.checks,
      requirements: v.requirements.map((r: any) => ({ key: r.key, name: r.name, provided: r.provided })),
      missing_documents: v.missing_documents, info_request: v.info_request ? { message: v.info_request.message, documents: v.info_request.documents } : null,
      licence_expires_at: v.licence_expires_at, grace_until: v.grace_until, verified_at: v.verified_at, commercial: v.commercial,
      next_step: v.status === "verified" ? null : "The business owner completes verification in the Sedra app (Business > Verification).",
    }
  },
})
