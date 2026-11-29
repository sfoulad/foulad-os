import { appRoute } from "../../_route"
import { getPolicy, publicCountries } from "../../../../../lib/foulad/onboarding/policy"

/** GET /sedra/app/onboarding/countries — supported registration countries, licence types and activities (public). */
export const GET = appRoute({ auth: false }, async (req) => {
  const p = await getPolicy(req.scope)
  return { countries: publicCountries(p), registration_mode: p.registration_mode }
})
