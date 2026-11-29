import { z } from "zod"
import { appRoute } from "../../../_route"
import { getPolicy, policyHistory, setPolicy, POLICY_KEYS } from "../../../../../../lib/foulad/onboarding/policy"
import { phoneProviderStatus } from "../../../../../../lib/foulad/onboarding/phone"

/** GET /sedra/app/admin/onboarding/policy — registration mode, free-business limit, countries, enforcement, with history. */
export const GET = appRoute({ superAdmin: true }, async (req) => ({
  policy: await getPolicy(req.scope), keys: POLICY_KEYS, phone_verification: phoneProviderStatus(), history: await policyHistory(req.scope),
}))

/**
 * POST /sedra/app/admin/onboarding/policy — change one setting { key, value, reason }. Guardrails: public
 * registration needs phone_production_ready; phone_production_ready needs a configured production provider.
 */
export const POST = appRoute({ superAdmin: true, body: z.object({ key: z.string().max(60), value: z.unknown(), reason: z.string().max(500).optional() }).strict() }, async (req, b, ctx) =>
  setPolicy(req.scope, ctx!.actor.id, b.key, b.value, b.reason ?? null)
)
