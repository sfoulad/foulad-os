import { appRoute } from "../../../../_route"
import { seedBlockIndex } from "../../../../../../../lib/foulad/address/core"
import { audit } from "../../../../../../../lib/foulad/admin-audit"

/** POST /sedra/app/admin/address/blocks/refresh — reload the Bahrain block index from the bundled open-data extract. */
export const POST = appRoute({ superAdmin: true, limit: 5 }, async (req, _b, ctx) => {
  const r = await seedBlockIndex(req.scope)
  await audit(req.scope, ctx!.actor, null, "platform.address.blocks.refresh", "write", {}, { created: r.created, updated: r.updated })
  return r
})
