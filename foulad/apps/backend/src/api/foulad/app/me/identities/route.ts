import { appRoute } from "../../_route"
import { listIdentities } from "../../../../../lib/foulad/profile"
import { listIdentityProviders } from "../../../../../lib/foulad/identity"

/** GET /sedra/app/me/identities — linked sign-in methods and the providers that can be linked. */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const identities = await listIdentities(req.scope, ctx!.actor.id)
  return { identities, available_providers: listIdentityProviders(), can_unlink: identities.length > 1 }
})
