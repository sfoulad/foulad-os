import { appRoute } from "../../_route"
import { assertDevSecret } from "../../../../../lib/foulad/app-auth"
import { CLIENT_IP_CANDIDATE_HEADERS, clientIpDetails } from "../../../../../lib/foulad/client-ip"

/**
 * GET /sedra/app/diagnostics/client-ip — reserved test path. Shows how Core sees THIS request's client IP, to prove the
 * trust order in production (send a forged X-Real-IP or X-Forwarded-For and compare). Guarded like the developer
 * sign-in: 404 unless FOULAD_DEV_AUTH_SECRET is set; the secret goes in the `x-sedra-dev-secret` header (never in the
 * URL). Rate-limited. Returns only the caller's own request view; nothing is stored or logged, nothing about others.
 */
export const GET = appRoute({ auth: false, limit: 10 }, async (req) => {
  assertDevSecret(req.headers["x-sedra-dev-secret"])
  const h = req.headers as Record<string, string | string[] | undefined>
  const d = clientIpDetails(req as any)
  const present: Record<string, string | null> = {}
  for (const name of CLIENT_IP_CANDIDATE_HEADERS) {
    const v = h[name]
    present[name] = v === undefined ? null : Array.isArray(v) ? v.join(", ") : String(v).slice(0, 500)
  }
  return {
    ip: d.ip,
    source: d.source,
    trusted_header: d.trusted_header,
    gateway_signature_configured: (process.env.MCP_GATEWAY_SHARED_SECRET ?? "").length >= 32,
    socket_address: (req as any).socket?.remoteAddress ?? null,
    candidate_headers: present,
  }
})
