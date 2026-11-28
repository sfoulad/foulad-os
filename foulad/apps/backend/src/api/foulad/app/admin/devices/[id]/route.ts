import { z } from "zod"
import { appRoute } from "../../../_route"
import { FouladError } from "../../../../../../lib/foulad/errors"
import { audit } from "../../../../../../lib/foulad/admin-audit"
import { DEVICE_MODULE } from "../../../../../../modules/device"

/**
 * POST /sedra/app/admin/devices/:id { status?, name? } — business state only (active, maintenance, disabled).
 * There is deliberately no remote dispense, unlock or motor control.
 */
export const POST = appRoute(
  { superAdmin: true, limit: 30, body: z.object({ status: z.enum(["active", "maintenance", "disabled"]).optional(), name: z.string().min(1).max(80).optional() }).strict() },
  async (req, b, ctx) => {
    const svc = (req.scope as any).resolve(DEVICE_MODULE)
    const [d] = await svc.listDevices({ id: req.params.id }, { take: 1 })
    if (!d) throw new FouladError("not_found", "Device not found")
    const updated = await svc.updateDevices({ id: d.id, ...b })
    await audit(req.scope, ctx!.actor, d.tenant_id, "admin.devices.update", "write", b, { device_id: d.id, previous_status: d.status })
    return { device: { id: updated.id, code: updated.code, name: updated.name, status: updated.status } }
  }
)
