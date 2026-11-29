import { z } from "zod"
import { appRoute } from "../../../_route"
import { listSchemas, setSchema } from "../../../../../../lib/foulad/address/schema"
import { audit } from "../../../../../../lib/foulad/admin-audit"

/** GET /sedra/app/admin/address/schemas — country address schemas (Platform Admin). */
export const GET = appRoute({ superAdmin: true }, async (req) => listSchemas(req.scope))

/** POST /sedra/app/admin/address/schemas { schema } — create or replace one country's address schema (audited). */
export const POST = appRoute({ superAdmin: true, body: z.object({ schema: z.unknown() }).strict() }, async (req, b, ctx) => {
  const r = await setSchema(req.scope, ctx!.actor.id, b.schema)
  await audit(req.scope, ctx!.actor, null, "platform.address.schema.set", "write", { country_code: r.schema.country_code }, { previous: r.previous })
  return r
})
