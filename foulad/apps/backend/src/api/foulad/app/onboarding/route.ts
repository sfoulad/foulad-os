import { appRoute } from "../_route"
import { applicationView, currentApplication, eligibility } from "../../../../lib/foulad/onboarding/provisioning"

/**
 * GET /sedra/app/onboarding — self-service registration state: eligibility (with every reason code), the saved
 * draft (resume), supported countries and the current terms version. Poll this after a provisioning timeout.
 */
export const GET = appRoute({}, async (req, _b, ctx) => ({
  eligibility: await eligibility(req.scope, ctx!.actor),
  application: applicationView(await currentApplication(req.scope, ctx!.actor.id)),
}))
