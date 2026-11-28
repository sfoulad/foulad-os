import { appRoute } from "../_route"
import { catalog } from "../../../../lib/foulad/payment-providers"

/** GET /sedra/app/payment-providers — gateways a business can connect, with form metadata (any signed-in user). */
export const GET = appRoute({}, async () => ({ providers: catalog() }))
