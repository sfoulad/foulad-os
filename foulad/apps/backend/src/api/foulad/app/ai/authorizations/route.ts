import { appRoute } from "../../_route"
import { AuthorizeBody, authorizeAssistant } from "../../../../../lib/foulad/ai-authorization"

/**
 * POST /sedra/app/ai/authorizations — the person approves an AI assistant for one business (owner, people only).
 * Returns the assistant credential ONCE to the caller (the Sedra MCP gateway keeps it inside the encrypted OAuth
 * grant). reasons: owner_only / tenant_forbidden, scope_not_allowed, business_suspended, phone_verification_required.
 */
export const POST = appRoute({ limit: 20, body: AuthorizeBody }, async (req, b, ctx) => authorizeAssistant(req.scope, ctx!.actor, b))
