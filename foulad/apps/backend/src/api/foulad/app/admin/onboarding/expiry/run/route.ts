import { appRoute } from "../../../../_route"
import { processExpiries } from "../../../../../../../lib/foulad/onboarding/verification"

/** POST /sedra/app/admin/onboarding/expiry/run — run licence expiry processing now (normally daily at 06:00 Bahrain). */
export const POST = appRoute({ superAdmin: true, limit: 5 }, async (req) => processExpiries(req.scope))
