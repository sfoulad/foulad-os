import { reportDispenseFailure } from "../../../../../../lib/foulad/devices"
import { deviceRoute } from "../../../_handler"
/** POST /foulad/devices/vends/:id/failed — dispensing failed; void payment, release stock. */
export const POST = deviceRoute("dispense_failed", async (req, device) => reportDispenseFailure(req.scope, device, req.params.id, String((req.body as any)?.reason ?? "unspecified").slice(0, 200)))
