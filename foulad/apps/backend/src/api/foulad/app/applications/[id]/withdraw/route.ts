import { appRoute } from "../../../_route"
import { APP_ACCESS_MODULE } from "../../../../../../modules/app-access"
import { FouladError } from "../../../../../../lib/foulad/errors"

/** POST /foulad/app/applications/:id/withdraw */
export const POST = appRoute({}, async (req, _b, ctx) => {
  const access = (req.scope as any).resolve(APP_ACCESS_MODULE)
  const [a] = await access.listVendorApplications({ id: req.params.id, applicant_user_id: ctx!.actor.id }, { take: 1 })
  if (!a) throw new FouladError("not_found", "Application not found")
  if (a.status !== "pending") throw new FouladError("conflict", `Application is ${a.status}`)
  await access.updateVendorApplications({ id: a.id, status: "withdrawn" })
  return { id: a.id, status: "withdrawn" }
})
