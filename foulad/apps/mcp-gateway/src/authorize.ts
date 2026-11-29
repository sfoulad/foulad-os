import { FouladApi, isFouladToken } from "./foulad-api"
import type { Env } from "./index"

const SECURITY_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "content-security-policy": "default-src 'none'; img-src https://media.sedra.one; style-src 'unsafe-inline' https://fonts.bunny.net; font-src https://fonts.bunny.net; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

/** Sedra page in the Midad design family (Figtree, black and white, centred card). */
function page(title: string, body: string, status = 200) {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<link rel="icon" href="https://media.sedra.one/media/brand/sedra-logo-180.png"><link rel="preconnect" href="https://fonts.bunny.net">
<link rel="stylesheet" href="https://fonts.bunny.net/css?family=figtree:400,500,600,700|tajawal:400,500,700&display=swap">
<style>
:root{--slate-50:#f8fafc;--slate-200:#e2e8f0;--slate-300:#cbd5e1;--slate-400:#94a3b8;--slate-500:#64748b;--slate-700:#334155;--slate-900:#0f172a;--ink:#000;--err:#dc2626;color-scheme:light}
*{box-sizing:border-box}body{margin:0;background:var(--slate-50);color:var(--slate-900);font-family:Figtree,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased;line-height:1.5}
.shell{min-height:100vh;display:flex;flex-direction:column;align-items:center;padding:1.5rem 0}@media (min-width:640px){.shell{justify-content:center;padding:0 0 1.5rem}}
.brand{display:flex;align-items:center;gap:.625rem;color:var(--slate-900);text-decoration:none;font-weight:600;font-size:1.25rem;letter-spacing:-.025em}.brand img{width:36px;height:auto}
.card{width:100%;margin-top:1.5rem;padding:1.5rem;background:#fff;border-top:1px solid var(--slate-200);border-bottom:1px solid var(--slate-200);box-shadow:0 1px 2px 0 rgb(0 0 0/.05)}
@media (min-width:640px){.card{max-width:28rem;border:1px solid var(--slate-200);border-radius:.75rem}}
h1{font-weight:600;font-size:1.125rem;line-height:1.75rem;margin:0}p{margin:.5rem 0 0;font-size:.9375rem;color:var(--slate-700)}.kv{font-size:.8125rem;color:var(--slate-500);word-break:break-all}
label{display:block;margin-top:1.25rem;font-weight:500;font-size:.875rem;color:var(--slate-700)}
input{display:block;width:100%;margin-top:.25rem;padding:.55rem .75rem;font:inherit;font-size:.875rem;color:var(--slate-900);border:1px solid var(--slate-300);border-radius:.5rem;box-shadow:0 1px 2px 0 rgb(0 0 0/.05);background:#fff}
input:focus{outline:none;border-color:var(--ink);box-shadow:0 0 0 1px var(--ink)}
button{margin-top:1.25rem;width:100%;min-height:44px;border:0;border-radius:999px;background:var(--ink);color:#fff;font:inherit;font-weight:600;cursor:pointer}button:hover{background:#2a2a2a}
.err{color:var(--err);font-weight:600}code{font-size:.75rem}.foot{margin-top:1.5rem;font-size:.75rem;color:var(--slate-400)}.foot a{color:inherit;text-decoration:none}.foot a+a{margin-inline-start:1rem}
</style></head><body><div class="shell"><a class="brand" href="https://sedra.one/"><img src="https://media.sedra.one/media/brand/sedra-icon-transparent-512.png" alt="" width="36" height="37">Sedra</a>
<div class="card">${body}</div><p class="foot"><a href="https://sedra.one/privacy">Privacy</a><a href="https://sedra.one/terms">Terms</a><a href="https://sedra.one/support">Support</a></p></div></body></html>`,
    { status, headers: SECURITY_HEADERS }
  )
}

/**
 * OAuth authorization UI and public pages. The human proves authority by
 * presenting a Sedra API credential issued (and revocable) in Sedra
 * The raw credential is stored only inside the encrypted grant props;
 * the AI client receives an OAuth access token, never the credential.
 * Extension point: a future central identity (OIDC / SSO) sign-in can replace the paste step here.
 */
export const authorizeHandler = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === "/health") {
      return Response.json({ service: "sedra-mcp", ok: true })
    }

    if (url.pathname === "/" && request.method === "GET") {
      return page("Sedra MCP gateway", `<h1>Sedra MCP gateway</h1>
<p>Remote MCP endpoint for authorized AI assistants (bring your own AI).</p>
<p class="kv">Endpoint: <code>${esc(url.origin)}/mcp</code> (Streamable HTTP)<br>Auth: OAuth 2.1 with PKCE and dynamic client registration (sign in with a one-time connect code from the Sedra app), or a Sedra API credential as a Bearer token.</p>
<p>Guide: <a href="https://developers.sedra.one/ai/claude/">Connect Claude to Sedra</a></p>`)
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
      return page("Connect to Sedra", `<h1>Connect an AI assistant</h1>
<p><strong>${esc(client?.clientName ?? "An MCP client")}</strong> wants to operate Sedra on your behalf.</p>
<p class="kv">Redirect: <code>${esc(oauthReq.redirectUri)}</code></p>
<p>In the Sedra app, open <strong>AI &amp; Integrations</strong>, choose <strong>Connect an AI assistant</strong> and enter the code it shows. You choose what the assistant may do there, and you can disconnect it at any time.</p>
<form method="post" action="/authorize" autocomplete="off">
<input type="hidden" name="state_id" value="${esc(stateId)}">
<label for="c">Connect code</label>
<input id="c" name="code" required placeholder="SDR-XXXX-XXXX" spellcheck="false" autocapitalize="characters" inputmode="text" maxlength="20" pattern="[A-Za-z0-9-]{8,20}">
<button type="submit">Connect</button>
</form>
<details style="margin-top:1.25rem"><summary class="kv">Developers: use a Sedra API credential instead</summary>
<form method="post" action="/authorize" autocomplete="off">
<input type="hidden" name="state_id" value="${esc(stateId)}">
<label for="t">Sedra API credential</label>
<input id="t" name="token" type="password" placeholder="sdr_ai_..." spellcheck="false">
<button type="submit">Authorize</button>
</form></details>`)
    }

    if (url.pathname === "/authorize" && request.method === "POST") {
      const form = await request.formData()
      const stateId = String(form.get("state_id") ?? "")
      const token = String(form.get("token") ?? "").trim()
      const raw = stateId ? await env.OAUTH_KV.get(`authz:${stateId}`) : null
      if (!raw) return page("Expired", `<h1>Request expired</h1><p>Start the connection again from your AI client.</p>`, 400)
      await env.OAUTH_KV.delete(`authz:${stateId}`) // single use
      const oauthReq = JSON.parse(raw)
      const code = String(form.get("code") ?? "").trim()
      let tokenToUse = token
      if (code) {
        // One-time connect code from the Sedra app: Sedra mints the assistant's credential now; nobody sees it.
        const client = await env.OAUTH_PROVIDER.lookupClient(oauthReq.clientId).catch(() => null)
        const r = await fetch(`${env.FOULAD_API_URL.replace(/\/$/, "")}/sedra/agent/connect/redeem`, { method: "POST", headers: { "content-type": "application/json", "user-agent": "sedra-mcp-gateway/0.3", "x-forwarded-for": request.headers.get("cf-connecting-ip") ?? "" }, body: JSON.stringify({ code, client_name: client?.clientName ?? undefined }) })
        const j: any = await r.json().catch(() => null)
        if (!r.ok || !j?.token) return page("Code not accepted", `<h1>Code not accepted</h1><p class="err">${esc(j?.error?.user_message?.en ?? j?.error?.message ?? "This code is not valid, expired or was already used.")}</p><p>Create a new code in the Sedra app and start the connection again from your assistant.</p>`, 400)
        tokenToUse = j.token
      }
      if (!isFouladToken(tokenToUse)) return page("Invalid credential", `<h1>Invalid credential</h1><p class="err">Enter the connect code from the Sedra app.</p>`, 400)
      let actor
      try {
        actor = (await new FouladApi(env.FOULAD_API_URL, tokenToUse).catalog()).actor
      } catch {
        return page("Invalid credential", `<h1>Credential rejected</h1><p class="err">Sedra did not accept this credential (revoked, expired or wrong).</p>`, 401)
      }
      const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
        request: oauthReq,
        userId: actor.id,
        metadata: { label: actor.name ?? actor.id },
        scope: oauthReq.scope ?? ["sedra"],
        props: { apiToken: tokenToUse, actorId: actor.id, actorName: actor.name },
      })
      return Response.redirect(redirectTo, 302)
    }

    return new Response("Not found", { status: 404 })
  },
}
