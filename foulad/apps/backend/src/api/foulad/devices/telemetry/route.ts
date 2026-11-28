import { z } from "zod"
import { DEVICE_MODULE } from "../../../../modules/device"
import { FouladError } from "../../../../lib/foulad/errors"
import { deviceRoute } from "../_handler"
const Body = z.object({
  temperature_c: z.number().min(-40).max(90).optional(),
  door_open: z.boolean().optional(),
  power: z.enum(["mains", "battery"]).optional(),
  error_codes: z.array(z.string().max(32)).max(20).optional(),
  firmware: z.string().max(40).optional(),
  maintenance_requested: z.boolean().optional(),
}).strict()
/** POST /foulad/devices/telemetry — health and maintenance status. */
export const POST = deviceRoute("telemetry", async (req, device) => {
  const p = Body.safeParse(req.body)
  if (!p.success) throw new FouladError("invalid_input", "Invalid telemetry", z.treeifyError(p.error))
  const svc = (req.scope as any).resolve(DEVICE_MODULE)
  await svc.updateDevices({ id: device.id, telemetry: { ...p.data, reported_at: new Date().toISOString() }, ...(p.data.maintenance_requested ? { status: "maintenance" } : {}) })
  return { accepted: true }
})
