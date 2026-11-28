import { confirmVendPayment } from "../../../../../../lib/foulad/devices"
import { FouladError } from "../../../../../../lib/foulad/errors"
import { deviceRoute } from "../../../_handler"
/** POST /foulad/devices/vends/:id/payment — payment terminal approved; creates the order. */
export const POST = deviceRoute("payment_confirmed", async (req, device) => {
  const ref = (req.body as any)?.payment_reference
  if (!ref || typeof ref !== "string" || ref.length > 128) throw new FouladError("invalid_input", "payment_reference required")
  return confirmVendPayment(req.scope, device, req.params.id, ref)
})
