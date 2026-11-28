import { deviceCatalog } from "../../../../lib/foulad/devices"
import { deviceRoute } from "../_handler"
/** GET /foulad/devices/catalog — price & availability sync for this machine. */
export const GET = deviceRoute(null, async (req, device) => ({ device: device.code, currency_code: "bhd", synced_at: new Date().toISOString(), items: await deviceCatalog(req.scope, device) }))
