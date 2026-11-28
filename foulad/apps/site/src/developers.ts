/**
 * sedra.one/developers: generated from the live OpenAPI (https://api.sedra.one/foulad/openapi),
 * so every backend deploy updates the docs. No client JavaScript (works with <details> on phones).
 */
const OPENAPI_URL = "https://api.sedra.one/foulad/openapi"
const API_BASE = "https://api.sedra.one"
const MCP_URL = "https://mcp.sedra.one/mcp"

let cache: { at: number; spec: any } | null = null
export async function loadSpec(): Promise<any> {
  if (cache && Date.now() - cache.at < 300_000) return cache.spec
  try {
    const r = await fetch(OPENAPI_URL, { headers: { accept: "application/json" } })
    if (!r.ok) throw new Error(String(r.status))
    cache = { at: Date.now(), spec: await r.json() }
  } catch (e) {
    if (!cache) throw e // serve stale on upstream error
  }
  return cache!.spec
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)
const md = (s: string) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>")

export const devCss = `
.dev .doc-nav{display:flex;flex-wrap:wrap;gap:.5rem;margin:0 0 1.25rem}.dev .doc-nav a{border:1px solid var(--slate-200);border-radius:999px;padding:.3rem .9rem;font-size:.875rem;text-decoration:none;color:var(--slate-600);background:#fff}.dev .doc-nav a.on{background:var(--ink);color:#fff;border-color:var(--ink)}
.dev pre{background:#0b0b0c;color:#f2f2f2;border-radius:.75rem;padding:1rem;overflow-x:auto;font-size:13px;line-height:1.55;margin:.75rem 0 0}.dev code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.85em;background:#f1f5f9;padding:.1rem .35rem;border-radius:.35rem;word-break:break-word}.dev pre code{background:none;padding:0;color:inherit;font-size:inherit}
.dev details{border:1px solid var(--slate-200);border-radius:.75rem;background:#fff;margin-top:.6rem}.dev details[open]{box-shadow:0 1px 2px rgb(0 0 0/.05)}
.dev summary{list-style:none;cursor:pointer;padding:.85rem 1rem;display:flex;flex-wrap:wrap;align-items:center;gap:.5rem}.dev summary::-webkit-details-marker{display:none}
.dev summary .t{font-weight:600;color:var(--slate-900)}.dev summary .n{font-family:ui-monospace,Menlo,monospace;font-size:12.5px;color:var(--slate-500);flex-basis:100%}
.dev .op{padding:0 1rem 1rem;font-size:14.5px}.dev .badge{display:inline-block;font-size:11px;font-weight:600;border-radius:999px;padding:.1rem .55rem;border:1px solid var(--slate-200);color:var(--slate-600)}
.dev .b-read{background:#f1f5f9}.dev .b-write{background:#111;color:#fff;border-color:#111}.dev .b-sensitive{background:#fff7e6;color:#8a5a00;border-color:#f0d49a}
.dev dl.params{margin:.75rem 0 0}.dev dl.params dt{margin-top:.6rem;font-family:ui-monospace,Menlo,monospace;font-size:13px;color:var(--slate-900);font-weight:600}.dev dl.params dt .req{color:#b91c1c;font-family:inherit;font-size:11px;margin-inline-start:.35rem}.dev dl.params dd{margin:.15rem 0 0;color:var(--slate-600);font-size:13.5px}
.dev h2.group{margin-top:2rem;font-size:1.05rem;text-transform:capitalize}.dev table{width:100%;border-collapse:collapse;font-size:14px;margin-top:.75rem}.dev td,.dev th{border-top:1px solid var(--slate-200);padding:.5rem .4rem;text-align:start;vertical-align:top}
`

function typeOf(p: any): string {
  if (!p) return "any"
  if (p.enum) return p.enum.map((v: any) => JSON.stringify(v)).join(" | ")
  if (p.type === "array") return `array of ${typeOf(p.items)}`
  if (p.anyOf) return p.anyOf.map(typeOf).join(" | ")
  if (p.format) return `${p.type} (${p.format})`
  return p.type ?? "object"
}
function notes(p: any) {
  const n: string[] = []
  if (p.description) n.push(esc(p.description))
  if (p.default !== undefined) n.push(`default <code>${esc(JSON.stringify(p.default))}</code>`)
  const big = (v: any) => typeof v === "number" && Math.abs(v) >= 1e15 // hide JS safe-integer bounds
  const min = big(p.minimum) ? undefined : p.minimum, max = big(p.maximum) ? undefined : p.maximum
  if (min !== undefined || max !== undefined) n.push(max === undefined ? `minimum ${min}` : min === undefined ? `maximum ${max}` : `range ${min}–${max}`)
  if (p.minLength !== undefined || p.maxLength !== undefined) n.push(`length ${p.minLength ?? 0}–${p.maxLength ?? "…"}`)
  if (p.pattern) n.push(`pattern <code>${esc(p.pattern)}</code>`)
  return n.join(" · ")
}
function params(schema: any, prefix = ""): string {
  const props = schema?.properties ?? {}
  const req = new Set(schema?.required ?? [])
  return Object.entries(props).map(([k, p]: any) => {
    const nested = p.type === "array" && p.items?.properties ? params(p.items, `${prefix}${k}[].`) : p.type === "object" && p.properties ? params(p, `${prefix}${k}.`) : ""
    return `<dt>${esc(prefix + k)}${req.has(k) ? '<span class="req">required</span>' : ""}</dt><dd><code>${esc(typeOf(p))}</code>${notes(p) ? ` · ${notes(p)}` : ""}</dd>${nested}`
  }).join("")
}
function sample(schema: any): any {
  const out: any = {}
  for (const [k, p] of Object.entries<any>(schema?.properties ?? {})) {
    if (!(schema.required ?? []).includes(k) && p.default === undefined) continue
    out[k] = p.default ?? (p.enum ? p.enum[0] : p.type === "integer" || p.type === "number" ? 1 : p.type === "boolean" ? false : p.type === "array" ? (p.items?.properties ? [sample(p.items)] : []) : p.type === "object" ? sample(p) : "…")
  }
  return out
}

export function operations(spec: any) {
  return Object.entries<any>(spec.paths).map(([path, v]) => ({ path, ...v.post })).filter((o) => !o["x-sedra-human-only"])
}

function opHtml(o: any) {
  const body = o.requestBody?.content?.["application/json"]?.schema ?? {}
  const input = body.properties?.input ?? {}
  const action = o["x-sedra-action"]
  const badge = action === "sensitive" ? '<span class="badge b-sensitive">needs approval</span>' : action === "write" ? '<span class="badge b-write">write</span>' : '<span class="badge b-read">read</span>'
  const desc = String(o.description ?? "").split("\n\n")[0]
  const req: any = {}
  if (o["x-sedra-tenant-scoped"]) req.tenant = "your-business-handle"
  req.input = sample(input)
  if (action !== "read") req.idempotency_key = "a-unique-key-per-change"
  const curl = `curl -X POST ${API_BASE}${o.path} \\\n  -H "Authorization: Bearer $SEDRA_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(req)}'`
  return `<details id="${esc(o["x-sedra-capability"])}"><summary>${badge}<span class="t">${esc(o.summary)}</span><span class="n">${esc(o["x-sedra-capability"])}</span></summary><div class="op">
<p>${md(desc)}</p>
<p class="muted">Scope <code>${esc(o["x-sedra-scope"])}</code> · ${o["x-sedra-tenant-scoped"] ? `role ≥ <code>${esc(o["x-sedra-min-role"])}</code> in the business` : "platform level"}${o["x-sedra-supports-dry-run"] ? " · supports <code>dry_run</code>" : ""}${o["x-sedra-vendor-aware"] ? " · available to marketplace vendors (own data only)" : ""} · MCP tool <code>${esc(o["x-sedra-mcp-tool"])}</code></p>
${Object.keys(input.properties ?? {}).length ? `<dl class="params">${params(input, "input.")}</dl>` : '<p class="muted">No input fields.</p>'}
<pre><code>${esc(curl)}</code></pre></div></details>`
}

export function apiReference(spec: any) {
  const ops = operations(spec)
  const groups = new Map<string, any[]>()
  for (const o of ops) groups.set(o.tags?.[0] ?? "other", [...(groups.get(o.tags?.[0] ?? "other") ?? []), o])
  return `<h1>API reference</h1><p>Generated from the live API (${ops.length} operations). Updated automatically with every release.</p>
<section><p>Every operation is <code>POST ${API_BASE}/foulad/agent/invoke/&lt;operation&gt;</code> with a JSON body <code>{ tenant, input, idempotency_key?, dry_run?, reason? }</code>. Machine-readable spec: <a href="${OPENAPI_URL}">OpenAPI 3.1</a>.</p></section>
${[...groups].map(([g, os]) => `<h2 class="group">${esc(g)}</h2>${os.map(opHtml).join("")}`).join("")}
<section><p class="muted">Team management (invitations, members) is available in the Sedra app only and is not exposed to API credentials.</p></section>`
}

export function mcpGuide(spec: any) {
  const ops = operations(spec)
  return `<h1>MCP: connect your AI assistant</h1><p>Sedra speaks the Model Context Protocol, so Claude or any MCP-capable assistant can operate your business with the same permissions, approvals and audit trail as the API.</p>
<section><h2>Endpoint</h2><p><code>${MCP_URL}</code> (Streamable HTTP). Authentication: OAuth 2.1 with PKCE and dynamic client registration, or your Sedra API credential as a Bearer token.</p></section>
<section><h2>Claude (app or web)</h2><ol><li>Settings → Connectors → <b>Add custom connector</b>.</li><li>URL: <code>${MCP_URL}</code></li><li>Sedra opens a sign-in page: paste your Sedra API credential once. Claude then receives its own token; it never sees your credential.</li></ol><p class="muted">Custom connectors depend on your Claude plan.</p></section>
<section><h2>Claude Code</h2><pre><code>claude mcp add --transport http sedra ${MCP_URL} \\
  --header "Authorization: Bearer $SEDRA_API_KEY"</code></pre></section>
<section><h2>Other assistants</h2><p>Any client supporting remote MCP over Streamable HTTP works with the same URL (OAuth or Bearer). Clients without MCP can call the <a href="/developers/api">REST API</a> directly.</p></section>
<section><h2>How it behaves</h2><ul><li>Start with <code>tenants_list</code>, then <code>select_business</code>.</li><li>Changes need an <code>idempotency_key</code>; use <code>dry_run</code> to preview.</li><li>Refunds, deletions, bulk price and commission changes only create an approval request; a person approves it in the Sedra app.</li><li>Text written by businesses or customers is marked as untrusted, so assistants don't follow instructions hidden in it.</li><li>No raw database, SQL or shell access exists.</li></ul></section>
<section><h2>Tools (${ops.length + 2})</h2><table><tr><th>Tool</th><th>What it does</th></tr><tr><td><code>select_business</code></td><td>Choose the business for this session</td></tr><tr><td><code>current_business</code></td><td>Show the selected business</td></tr>${ops.map((o) => `<tr><td><code>${esc(o["x-sedra-mcp-tool"])}</code></td><td>${esc(o.summary)}${o["x-sedra-action"] === "sensitive" ? " (approval)" : ""} · <a href="/developers/api#${esc(o["x-sedra-capability"])}">details</a></td></tr>`).join("")}</table></section>`
}

export function overview() {
  return `<h1>Sedra for developers</h1><p>Automate your business on Sedra: catalog, inventory, orders, fulfilment, promotions, marketplace vendors and reports, from your own systems or your AI assistant.</p>
<section><h2>Two ways in</h2><ul><li><b>REST API:</b> <code>${API_BASE}/foulad/agent/invoke/&lt;operation&gt;</code>. See the <a href="/developers/api">API reference</a>.</li><li><b>MCP</b> for AI assistants: <code>${MCP_URL}</code>. See <a href="/developers/mcp">connect your AI</a>.</li></ul><p>Both run the same operations with the same rules.</p></section>
<section><h2>Credentials</h2><p>Requests use a Sedra API credential: <code>Authorization: Bearer sdr_ai_…</code> (assistants) or <code>sdr_int_…</code> (integrations). A credential has <b>scopes</b> (what kinds of action) and a <b>role in each business</b> (viewer, operator, manager, owner). Both must allow an operation. Credentials expire and can be revoked instantly. Request one at <a href="mailto:privacy@sedra.one">privacy@sedra.one</a>; self-service issuing in the Sedra app is coming.</p></section>
<section><h2>Quick start</h2><pre><code>export SEDRA_API_KEY=sdr_ai_...
curl -X POST ${API_BASE}/foulad/agent/invoke/tenants.list \\
  -H "Authorization: Bearer $SEDRA_API_KEY" -H "Content-Type: application/json" -d '{"input":{}}'

curl -X POST ${API_BASE}/foulad/agent/invoke/catalog.products.search \\
  -H "Authorization: Bearer $SEDRA_API_KEY" -H "Content-Type: application/json" \\
  -d '{"tenant":"your-business-handle","input":{"q":"charger","limit":10}}'</code></pre></section>
<section><h2>Responses</h2><pre><code>{ "ok": true, "status": "success", "data": { … },
  "meta": { "audit_id": "aud_…", "request_id": "req_…" } }</code></pre><p><code>status</code> is <code>success</code>, <code>dry_run</code>, <code>pending_approval</code> (HTTP 202, with <code>approval_id</code>), <code>replayed</code> (same idempotency key) or <code>error</code>.</p></section>
<section><h2>Errors</h2><table><tr><th>HTTP</th><th>code</th><th>Meaning</th></tr><tr><td>401</td><td>unauthenticated</td><td>Missing, invalid, expired or revoked credential</td></tr><tr><td>403</td><td>forbidden / tenant_forbidden</td><td>Missing scope or role, or no access to that business</td></tr><tr><td>400</td><td>invalid_input / idempotency_key_required</td><td>Fix the request (details included)</td></tr><tr><td>404</td><td>not_found</td><td>Unknown item in this business</td></tr><tr><td>409</td><td>idempotency_conflict / conflict</td><td>Key reused with a different request, or invalid state</td></tr><tr><td>429</td><td>rate_limited</td><td>Slow down; retry after the indicated time</td></tr></table></section>
<section><h2>Limits and good practice</h2><ul><li>Per credential: 120 reads, 30 writes and 10 sensitive requests per minute.</li><li>Send a unique <code>idempotency_key</code> with every change and reuse it when retrying.</li><li>Use <code>dry_run: true</code> to preview a change.</li><li>Prices are in the business currency's major units (BHD has 3 decimals: 12.5 = 12.500 BHD).</li></ul></section>`
}
