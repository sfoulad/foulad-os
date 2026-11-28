import { z } from "zod"
import { startVend } from "../../../../lib/foulad/devices"
import { FouladError } from "../../../../lib/foulad/errors"
import { deviceRoute } from "../_handler"
const Body = z.object({ items: z.array(z.object({ variant_id: z.string(), quantity: z.number().int().min(1).max(10) })).min(1).max(5), sandbox_scenario: z.enum(["success", "decline"]).optional() }).strict()
/** POST /foulad/devices/vends — customer selected products; reserve via cart + payment session. */
export const POST = deviceRoute("vend_started", async (req, device) => {
  const p = Body.safeParse(req.body)
  if (!p.success) throw new FouladError("invalid_input", "Invalid vend", z.treeifyError(p.error))
  return startVend(req.scope, device, p.data.items, p.data.sandbox_scenario)
})
