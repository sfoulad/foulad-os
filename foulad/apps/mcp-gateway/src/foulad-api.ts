/** Thin client for the Foulad OS Agent API. The backend is the security authority. */
export type CapabilityDescriptor = {
  name: string
  title: string
  description: string
  action: "read" | "write" | "sensitive"
  scope: string
  min_role: string
  tenant_scoped: boolean
  requires_approval: boolean
  requires_idempotency_key: boolean
  supports_dry_run: boolean
  returns_untrusted_content: boolean
  input_schema: any
  usable: boolean
}

export type Catalog = {
  actor: { id: string; name?: string; scopes: string[] | "*"; memberships: Record<string, string> }
  capabilities: CapabilityDescriptor[]
}

export class FouladApi {
  constructor(private baseUrl: string, private token: string) {}

  private async req(path: string, init: RequestInit = {}) {
    const res = await fetch(this.baseUrl.replace(/\/$/, "") + path, {
      ...init,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.token}`,
        "x-foulad-channel": "mcp",
        "user-agent": "foulad-os-mcp-gateway/0.1",
        ...(init.headers ?? {}),
      },
    })
    const text = await res.text()
    let json: any
    try {
      json = JSON.parse(text)
    } catch {
      json = { ok: false, status: "error", error: { code: "upstream_error", message: `Foulad OS returned HTTP ${res.status}` } }
    }
    return { status: res.status, json }
  }

  async catalog(): Promise<Catalog> {
    const r = await this.req("/foulad/agent/capabilities")
    if (r.status !== 200) throw new Error(r.json?.error?.message ?? `capabilities: HTTP ${r.status}`)
    return r.json
  }

  invoke(capability: string, body: Record<string, unknown>) {
    return this.req(`/foulad/agent/invoke/${encodeURIComponent(capability)}`, { method: "POST", body: JSON.stringify(body) })
  }
}

export const isFouladToken = (t: string) => /^fos_(ai|int)_[0-9a-f]{12}_[A-Za-z0-9_-]{43}$/.test(t)
