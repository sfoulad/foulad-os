/**
 * Request routing for the gateway (pure; unit-tested in test/routing.test.mjs).
 *
 * Two protected resources, one authorization server:
 * - the canonical root, https://mcp.sedra.one (Streamable HTTP at "/"), and
 * - https://mcp.sedra.one/mcp, kept for existing connections, grants and registered clients.
 * They are distinct OAuth resources (RFC 8707 / RFC 9728): a token is bound to exactly one and refused at the other.
 */
export function resourcesFor(publicUrl: string) {
  const origin = new URL(publicUrl).origin
  return { origin, root: origin, mcp: `${origin}/mcp` }
}

/** "/" is the MCP endpoint for MCP traffic; a plain browser GET (no text/event-stream) still gets the landing page. */
export function isRootMcpRequest(request: Request) {
  const m = request.method
  if (m === "POST" || m === "DELETE" || m === "OPTIONS") return true
  if (m === "GET") return (request.headers.get("accept") ?? "").includes("text/event-stream")
  return false
}

const AS_PATHS = new Set(["/.well-known/oauth-authorization-server", "/token", "/register"])
const PRM = "/.well-known/oauth-protected-resource"

export type Route = "prm_mcp" | "prm_root" | "mcp" | "root" | "as" | "app"
/** Which handler serves a request. */
export function route(request: Request): Route {
  const path = new URL(request.url).pathname
  if (path === `${PRM}/mcp`) return "prm_mcp"
  if (path === PRM || path.startsWith(`${PRM}/`)) return "prm_root"
  if (path === "/mcp" || path.startsWith("/mcp/")) return "mcp"
  if (path === "/" && isRootMcpRequest(request)) return "root"
  if (AS_PATHS.has(path)) return "as"
  return "app"
}
