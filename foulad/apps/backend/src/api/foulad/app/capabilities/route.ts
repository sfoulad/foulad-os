import { appRoute } from "../_route"
import { describeCapability, listCapabilities } from "../../../../lib/foulad/capabilities"

/** GET /foulad/app/capabilities — every operation the app can call through /invoke, with schemas. */
export const GET = appRoute({}, async () => ({ capabilities: listCapabilities().map(describeCapability) }))
