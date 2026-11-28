import { appRoute } from "../../_route"
import "../../../../../lib/foulad/app-auth"
import { listIdentityProviders } from "../../../../../lib/foulad/identity"

/** GET /sedra/app/auth/providers — sign-in methods enabled in this deployment (render buttons from this). */
export const GET = appRoute({ auth: false, limit: 60 }, async () => ({ providers: listIdentityProviders() }))
