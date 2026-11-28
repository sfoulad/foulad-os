import { z } from "zod"
import { appRoute } from "../../../../_route"
import { linkIdentity } from "../../../../../../../lib/foulad/profile"

const Reauth = z.object({ provider: z.string() }).passthrough()
/**
 * POST /sedra/app/me/identities/{provider}/link — link Apple or Google to THIS account.
 * Apple: { identity_token, nonce, full_name? }. Google: { id_token, nonce? } (the same tokens used to sign in).
 * Needs recent authentication: signed in within 10 minutes, or reauth { provider, ...token of a linked method }.
 * 409 reason=identity_in_use when the identity belongs to another Sedra user. Never creates or merges accounts.
 */
export const POST = appRoute({ limit: 10, body: z.object({ reauth: Reauth.optional() }).passthrough() }, async (req, b: any, ctx) => {
  const { reauth, ...credential } = b
  return linkIdentity(req.scope, ctx!.actor, ctx!.sessionId, String(req.params.provider), credential, reauth)
})
