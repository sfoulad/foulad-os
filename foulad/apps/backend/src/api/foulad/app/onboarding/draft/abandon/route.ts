import { appRoute } from "../../../_route"
import { abandonDraft } from "../../../../../../lib/foulad/onboarding/provisioning"

/** POST /sedra/app/onboarding/draft/abandon — discard the saved registration. */
export const POST = appRoute({ limit: 10 }, async (req, _b, ctx) => abandonDraft(req.scope, ctx!.actor))
