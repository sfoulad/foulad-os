/** Canonical root and /mcp routing. Offline, pure. */
import test from "node:test"
import assert from "node:assert/strict"
import { resourcesFor, route } from "../src/routing.ts"

const O = "https://mcp.sedra.one"
const r = (path, method = "GET", headers = {}) => route(new Request(O + path, { method, headers }))

test("two distinct resources: the canonical root and /mcp", () => {
  assert.deepEqual(resourcesFor(`${O}/`), { origin: O, root: O, mcp: `${O}/mcp` })
})

test("/ is a Streamable HTTP MCP endpoint without redirects; a browser still gets the landing page", () => {
  assert.equal(r("/", "POST"), "root")
  assert.equal(r("/", "DELETE"), "root")
  assert.equal(r("/", "OPTIONS"), "root")
  assert.equal(r("/", "GET", { accept: "text/event-stream" }), "root")
  assert.equal(r("/", "GET", { accept: "text/html,application/xhtml+xml" }), "app")
  assert.equal(r("/", "GET"), "app")
  assert.equal(r("/", "HEAD"), "app")
})

test("/mcp keeps working for existing connections", () => {
  for (const m of ["GET", "POST", "DELETE", "OPTIONS"]) assert.equal(r("/mcp", m), "mcp")
  assert.equal(r("/mcp/anything", "POST"), "mcp")
  assert.equal(r("/mcpx", "POST"), "app")
})

test("protected resource metadata for each resource; authorization server endpoints; everything else is the app", () => {
  assert.equal(r("/.well-known/oauth-protected-resource"), "prm_root")
  assert.equal(r("/.well-known/oauth-protected-resource/mcp"), "prm_mcp")
  assert.equal(r("/.well-known/oauth-protected-resource/other"), "prm_root") // answered 404 by the root resource
  for (const p of ["/.well-known/oauth-authorization-server", "/token", "/register"]) assert.equal(r(p, "POST"), "as")
  for (const p of ["/authorize", "/authorize/consent", "/health"]) assert.equal(r(p), "app")
})
