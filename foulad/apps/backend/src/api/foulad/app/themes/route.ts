import { appRoute } from "../_route"
import { THEMES } from "../../../../lib/foulad/website"

/** GET /sedra/app/themes — reusable website themes: supported modules and section types, defaults. */
export const GET = appRoute({}, async () => ({ themes: THEMES }))
