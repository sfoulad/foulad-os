import { appRoute } from "../../../_route"
import { compatibilityAudit } from "../../../../../../lib/foulad/onboarding/provisioning"

/** GET /sedra/app/admin/onboarding/compatibility — existing merchants and staff vs. the new phone and verification rules (read-only). */
export const GET = appRoute({ superAdmin: true }, async (req) => compatibilityAudit(req.scope))
