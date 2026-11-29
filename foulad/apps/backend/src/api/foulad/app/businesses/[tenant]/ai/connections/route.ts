import { z } from "zod"
import { appRoute } from "../../../../_route"
import { tenantFor } from "../../../../../../../lib/foulad/tenant-access"
import { vendorScopeIn } from "../../../../../../../lib/foulad/authz"
import { audit } from "../../../../../../../lib/foulad/admin-audit"
import { FouladError } from "../../../../../../../lib/foulad/errors"
import { createConnection, listConnections } from "../../../../../../../lib/foulad/ai-connections"

async function ownerOf(req: any, ctx: any) {
  const t = await tenantFor(req.scope, ctx.actor, req.params.tenant, "owner")
  if (vendorScopeIn(ctx.actor, t.id)) throw new FouladError("forbidden", "Marketplace vendor seats cannot connect assistants")
  if (ctx.actor.type !== "user") throw new FouladError("forbidden", "Only a person can connect an AI assistant")
  return t
}

/** GET …/ai/connections — AI assistants connected to this business (owners). */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await ownerOf(req, ctx)
  return { connections: await listConnections(req.scope, ctx!.actor, t.id) }
})

/** POST …/ai/connections { name?, access: read_only|assistant, expires_in_days? } — returns a one-time connect code (10 minutes) and the MCP URL. */
export const POST = appRoute({ limit: 10, body: z.object({ name: z.string().max(80).optional(), access: z.enum(["read_only", "assistant"]).default("assistant"), expires_in_days: z.number().int().min(1).max(365).optional() }).strict() }, async (req, b, ctx) => {
  const t = await ownerOf(req, ctx)
  const r = await createConnection(req.scope, ctx!.actor, t.id, b)
  await audit(req.scope, ctx!.actor, t.id, "ai.connections.create", "sensitive", { name: b.name ?? null, access: b.access }, { id: r.connection.id })
  return r
})
