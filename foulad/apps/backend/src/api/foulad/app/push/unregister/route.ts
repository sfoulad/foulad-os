import { z } from "zod"
import { appRoute } from "../../_route"
import { APP_ACCESS_MODULE } from "../../../../../modules/app-access"

/** POST /foulad/app/push/unregister { token } */
export const POST = appRoute({ body: z.object({ token: z.string().max(200) }) }, async (req, b, ctx) => {
  const svc = (req.scope as any).resolve(APP_ACCESS_MODULE)
  const [d] = await svc.listPushDevices({ token: b.token, user_id: ctx!.actor.id }, { take: 1 })
  if (d) await svc.updatePushDevices({ id: d.id, enabled: false })
  return { unregistered: !!d }
})
