import { FouladApi, isFouladToken } from "./foulad-api"
import type { Env } from "./index"

const SECURITY_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

function page(title: string, body: string, status = 200) {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>
:root{--bg:#f6f7f9;--card:#fff;--text:#0e1726;--muted:#5b6676;--line:#dde2e8;--primary:#0b1f3a;--accent:#c9a227;--err:#b42318}
@media (prefers-color-scheme:dark){:root{--bg:#0b0f16;--card:#121925;--text:#e6ebf2;--muted:#9aa5b4;--line:#243042;--primary:#c9a227;--accent:#c9a227;--err:#ff8a80}}
*{box-sizing:border-box}body{margin:0;font:15px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--text)}
main{max-width:520px;margin:48px auto;padding:0 16px}.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:24px}
h1{font-size:20px;margin:0 0 4px}.brand{font-weight:700;letter-spacing:.08em;color:var(--accent);font-size:12px}
p{color:var(--muted)}label{display:block;font-weight:600;margin:16px 0 6px}input{width:100%;padding:10px;border:1px solid var(--line);border-radius:6px;background:transparent;color:var(--text);font:13px ui-monospace,monospace}
button{margin-top:16px;width:100%;padding:11px;border:0;border-radius:6px;background:var(--primary);color:#fff;font-weight:600;cursor:pointer}
@media (prefers-color-scheme:dark){button{color:#0b0f16}}
.err{color:var(--err);font-weight:600}.kv{font-size:13px;color:var(--muted)}code{font-size:12px}
</style></head><body><main><div class="card"><div class="brand">FOULAD OS</div>${body}</div></main></body></html>`,
    { status, headers: SECURITY_HEADERS }
  )
}

/**
 * OAuth authorization UI and public pages. The human proves authority by
 * presenting a Foulad OS API credential issued (and revocable) in Foulad OS
 * Admin. The raw credential is stored only inside the encrypted grant props;
 * the AI client receives an OAuth access token, never the credential.
 * Planned: replace the paste step with Foulad ID (OIDC) sign-in.
 */
export const authorizeHandler = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === "/health") {
      return Response.json({ service: "foulad-os-mcp", ok: true })
    }

    if (url.pathname === "/" && request.method === "GET") {
      return page("Foulad OS MCP gateway", `<h1>Foulad OS MCP gateway</h1>
<p>Remote MCP endpoint for authorized AI assistants (bring your own AI).</p>
<p class="kv">Endpoint: <code>${esc(url.origin)}/mcp</code> (Streamable HTTP)<br>Auth: OAuth 2.1 with PKCE and dynamic client registration, or a Foulad OS API credential as a Bearer token.</p>`)
    }

    if (url.pathname === "/authorize" && request.method === "GET") {
      let oauthReq
      try {
        oauthReq = await env.OAUTH_PROVIDER.parseAuthRequest(request)
      } catch (e: any) {
        return page("Authorization error", `<h1>Invalid request</h1><p class="err">${esc(e?.description ?? e?.message ?? "Invalid authorization request")}</p>`, 400)
      }
      const client = await env.OAUTH_PROVIDER.lookupClient(oauthReq.clientId)
      const stateId = crypto.randomUUID()
      await env.OAUTH_KV.put(`authz:${stateId}`, JSON.stringify(oauthReq), { expirationTtl: 600 })
      return page("Connect to Foulad OS", `<h1>Connect an AI assistant</h1>
<p><strong>${esc(client?.clientName ?? "An MCP client")}</strong> wants to operate Foulad OS on your behalf.</p>
<p class="kv">Redirect: <code>${esc(oauthReq.redirectUri)}</code></p>
<p>Paste a Foulad OS API credential. Its scopes and business roles decide what the assistant can do, and you can revoke it in Foulad OS Admin at any time.</p>
<form method="post" action="/authorize" autocomplete="off">
<input type="hidden" name="state_id" value="${esc(stateId)}">
<label for="t">Foulad OS API credential</label>
<input id="t" name="token" type="password" required placeholder="fos_ai_..." spellcheck="false">
<button type="submit">Authorize</button>
</form>`)
    }

    if (url.pathname === "/authorize" && request.method === "POST") {
      const form = await request.formData()
      const stateId = String(form.get("state_id") ?? "")
      const token = String(form.get("token") ?? "").trim()
      const raw = stateId ? await env.OAUTH_KV.get(`authz:${stateId}`) : null
      if (!raw) return page("Expired", `<h1>Request expired</h1><p>Start the connection again from your AI client.</p>`, 400)
      await env.OAUTH_KV.delete(`authz:${stateId}`) // single use
      const oauthReq = JSON.parse(raw)
      if (!isFouladToken(token)) return page("Invalid credential", `<h1>Invalid credential</h1><p class="err">That is not a Foulad OS API credential.</p>`, 400)
      let actor
      try {
        actor = (await new FouladApi(env.FOULAD_API_URL, token).catalog()).actor
      } catch {
        return page("Invalid credential", `<h1>Credential rejected</h1><p class="err">Foulad OS did not accept this credential (revoked, expired or wrong).</p>`, 401)
      }
      const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
        request: oauthReq,
        userId: actor.id,
        metadata: { label: actor.name ?? actor.id },
        scope: oauthReq.scope ?? ["foulad"],
        props: { apiToken: token, actorId: actor.id, actorName: actor.name },
      })
      return Response.redirect(redirectTo, 302)
    }

    return new Response("Not found", { status: 404 })
  },
}
