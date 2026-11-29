import { appRoute } from "../../_route"
import { DraftData, saveDraft } from "../../../../../lib/foulad/onboarding/provisioning"

/** POST /sedra/app/onboarding/draft — save (merge) the resumable registration draft. Nothing is created yet. */
export const POST = appRoute({ limit: 60, body: DraftData }, async (req, b, ctx) => ({ application: await saveDraft(req.scope, ctx!.actor, b) }))
