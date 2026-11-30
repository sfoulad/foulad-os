import type { AiProvider, AiResult, AiTask, Route } from "../types"

/**
 * Claude adapter (first implementation of the Sedra provider interface). It is NOT wired to any network client in
 * this repository: `send` must be injected, and the live guard refuses unless the process is the production backend
 * with ANTHROPIC_API_KEY set on that service only, or the owner's one-off flag is present
 * (docs/claude-api-product-intelligence-config.md). Tests inject a fake `send` and assert the request shape.
 *
 * Claude API facts used here (owner-supplied, 2026-11) and marked TO VERIFY before the first live run:
 * - Messages API request: { model, max_tokens, system, messages, tools?, thinking: { type: "adaptive" },
 *   output_config: { effort } }; Opus 5.5 rejects budget_tokens and disabled thinking. TO VERIFY.
 * - Forced tool_choice ("any"/"tool") returns 400 on Opus 5.5 and Sonnet 5.5: use "auto". TO VERIFY.
 * - Structured output field name and shape (output_config.format / json schema). TO VERIFY; sent only when
 *   output_schema is set.
 * - Prompt caching: cache_control { type: "ephemeral" } on the last stable block (system, tools). TO VERIFY.
 * - stop_reason "refusal" is a normal outcome; usage fields input_tokens, output_tokens,
 *   cache_read_input_tokens, cache_creation_input_tokens. TO VERIFY.
 * - Server-side fallbacks (beta server-side-fallback-2026-07-01) are not used until verified.
 */
export const CLAUDE_MODELS: Record<Route, string> = { default: "claude-opus-5-5", cheaper: "claude-sonnet-5-5", cheapest: "claude-haiku-5-5" }

export type ClaudeSend = (request: Record<string, unknown>, o: { signal?: AbortSignal }) => Promise<any>

/** Same rule as runtime-env.ts (chore/dev-environment-isolation): production unless positively local. */
function productionRuntime(env: Record<string, string | undefined>) {
  if (env.NODE_ENV === "production") return true
  if (Object.keys(env).some((k) => k.startsWith("RAILWAY_") && k !== "RAILWAY_TOKEN" && k !== "RAILWAY_API_TOKEN" && !!env[k])) return true
  return !["development", "test"].includes(String(env.NODE_ENV ?? ""))
}

/** Why a live call is not allowed here, or null. Never reveals the key's value. */
export function liveCallBlocked(env: Record<string, string | undefined> = process.env): string | null {
  if (!env.ANTHROPIC_API_KEY) return "not_configured"
  if (!productionRuntime(env) && env.SEDRA_CLAUDE_LIVE_CALLS !== "owner-approved") return "not_production"
  return null
}

export function toClaudeRequest(task: AiTask, model: string): Record<string, unknown> {
  return {
    model,
    max_tokens: task.max_output_tokens,
    system: [{ type: "text", text: task.system, cache_control: { type: "ephemeral" } }],
    ...(task.tools.length ? { tools: task.tools.map((t, i) => ({ name: t.name.replace(/\./g, "_"), description: t.description, input_schema: t.input_schema, ...(i === task.tools.length - 1 ? { cache_control: { type: "ephemeral" } } : {}) })), tool_choice: { type: "auto" } } : {}),
    messages: task.messages.map((m) => ({ role: m.role, content: m.text })),
    thinking: { type: "adaptive" },
    output_config: { effort: task.effort, ...(task.output_schema ? { format: { type: "json_schema", schema: task.output_schema } } : {}) },
    metadata: { user_id: task.tenant_id },
  }
}

export function fromClaudeResponse(r: any, model: string): AiResult {
  const content: any[] = Array.isArray(r?.content) ? r.content : []
  const text = content.filter((b) => b?.type === "text").map((b) => b.text).join("") || null
  const stop = r?.stop_reason ?? null
  let structured: unknown = null
  if (text && stop !== "refusal") { try { structured = JSON.parse(text) } catch { structured = null } }
  return {
    status: stop === "refusal" ? "refused" : "completed",
    text: stop === "refusal" ? null : text,
    structured,
    tool_calls: content.filter((b) => b?.type === "tool_use").map((b) => ({ name: String(b.name).replace(/_/g, "."), input: b.input })),
    usage: {
      input_tokens: Number(r?.usage?.input_tokens ?? 0), output_tokens: Number(r?.usage?.output_tokens ?? 0),
      cache_read_input_tokens: Number(r?.usage?.cache_read_input_tokens ?? 0), cache_creation_input_tokens: Number(r?.usage?.cache_creation_input_tokens ?? 0),
    },
    provider: "claude", model: r?.model ?? model, provider_request_id: r?.id ?? null, stop_reason: stop,
  }
}

export class ClaudeProvider implements AiProvider {
  readonly id = "claude"
  constructor(private send: ClaudeSend | null = null, private env: Record<string, string | undefined> = process.env) {}
  modelFor(route: Route) { return CLAUDE_MODELS[route] }
  unavailable() { return liveCallBlocked(this.env) ?? (this.send ? null : "no_client") }
  async run(task: AiTask, o: { signal?: AbortSignal } = {}): Promise<AiResult> {
    const blocked = liveCallBlocked(this.env)
    if (blocked || !this.send) throw Object.assign(new Error(`Claude provider unavailable: ${blocked ?? "no_client"}`), { code: blocked ?? "no_client" })
    const model = this.modelFor(task.route)
    return fromClaudeResponse(await this.send(toClaudeRequest(task, model), o), model)
  }
}
