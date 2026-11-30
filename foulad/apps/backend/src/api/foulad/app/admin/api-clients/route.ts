import { z } from "zod"
import { appRoute } from "../../_route"
import { IssueApiClientBody, issueApiClient, listApiClients } from "../../../../../lib/foulad/api-clients"

/** GET /sedra/app/admin/api-clients?status=active|revoked — AI assistant and integration credentials (super admin). */
export const GET = appRoute({ superAdmin: true }, async (req, _b, ctx) => {
  const status = (req.query as any)?.status
  return { api_clients: await listApiClients(req.scope, ctx!.actor, { status: status === "active" || status === "revoked" ? status : undefined }) }
})

/** POST /sedra/app/admin/api-clients — issue a credential (super admin). The token is in this response only. */
export const POST = appRoute({ superAdmin: true, limit: 20, body: IssueApiClientBody }, async (req, b: z.infer<typeof IssueApiClientBody>, ctx) => issueApiClient(req.scope, ctx!.actor, b, { platformConsole: true }))
