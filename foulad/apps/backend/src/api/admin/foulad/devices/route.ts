import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "zod"
import { sendError } from "../../../../lib/foulad/http"
import { FouladError } from "../../../../lib/foulad/errors"
import { hasRole } from "../../../../lib/foulad/authz"
import { resolveTenant } from "../../../../lib/foulad/pipeline"
import { registerDevice } from "../../../../lib/foulad/devices"
import { adminActor } from "../_helpers"

const Body = z.object({ tenant: z.string(), code: z.string().regex(/^[A-Z0-9-]{3,24}$/), name: z.string().min(1).max(100), city: z.string().max(60).optional() }).strict()

/** POST /admin/foulad/devices — register a machine (tenant owner). Device secret is returned once. */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  try {
    const actor = await adminActor(req)
    const p = Body.safeParse(req.body)
    if (!p.success) throw new FouladError("invalid_input", "Invalid device", z.treeifyError(p.error))
    const t = await resolveTenant(req.scope, p.data.tenant)
    if (!t || !hasRole(actor, t.id, "owner")) throw new FouladError("tenant_forbidden", "Owner role required")
    const r = await registerDevice(req.scope, t.id, p.data)
    res.status(201).json({ device: { id: r.device.id, code: r.device.code, stock_location_id: r.device.stock_location_id }, token: r.token, warning: "Store this token in the machine's secure element. It cannot be shown again." })
  } catch (e) {
    sendError(res, e)
  }
}
