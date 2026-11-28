import { appRoute } from "../../../../_route"
import { revokeApiClient } from "../../../../../../../lib/foulad/api-clients"

/** POST /sedra/app/admin/api-clients/:id/revoke — immediate, irreversible (super admin). */
export const POST = appRoute({ superAdmin: true, limit: 30 }, async (req, _b, ctx) => revokeApiClient(req.scope, ctx!.actor, req.params.id))
