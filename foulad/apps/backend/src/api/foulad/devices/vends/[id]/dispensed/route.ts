import { confirmDispensed } from "../../../../../../lib/foulad/devices"
import { deviceRoute } from "../../../_handler"
/** POST /foulad/devices/vends/:id/dispensed — hardware confirmed delivery; fulfill + capture. */
export const POST = deviceRoute("dispensed", async (req, device) => confirmDispensed(req.scope, device, req.params.id))
