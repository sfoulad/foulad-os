import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "zod"
import { appActor } from "../../../lib/foulad/app-auth"
import { FouladError } from "../../../lib/foulad/errors"
import { sendError } from "../../../lib/foulad/http"
import { rateLimit } from "../../../lib/foulad/rate-limit"
import { withRequestContext, type Actor } from "../../../lib/foulad/authz"
import { clientIp } from "../../../lib/foulad/client-ip"
import { looksLikeApiCredential } from "../../../lib/foulad/merchant-only"

export type AppCtx = { actor: Actor; sessionId: string }

/** Wraps an app endpoint: per-IP rate limit, optional session auth, Zod body validation, uniform errors. */
export function appRoute<T extends z.ZodTypeAny>(
  opts: { auth?: boolean; body?: T; superAdmin?: boolean; limit?: number },
  fn: (req: MedusaRequest, body: z.infer<T>, ctx: AppCtx | null, res: MedusaResponse) => Promise<any>
) {
  return async (req: MedusaRequest, res: MedusaResponse) => {
    try {
      const ip = clientIp(req as any)
      const rl = rateLimit(`app:${req.path}:${ip}`, opts.limit ?? 120)
      if (!rl.allowed) {
        res.setHeader("Retry-After", String(Math.max(1, Math.ceil((rl.retryAfterMs ?? 60_000) / 1000))))
        throw new FouladError("rate_limited", "Too many requests", { retry_after_ms: rl.retryAfterMs ?? 60_000, limit: opts.limit ?? 120, window_seconds: 60, per: "ip_and_endpoint" })
      }
      let ctx: AppCtx | null = null
      if (opts.auth !== false) {
        // ADR 0015: the Sedra app API, including every /sedra/app/admin/* route, is for people. API client and AI
        // connection credentials (what MCP carries) are refused outright, before any session lookup.
        if (looksLikeApiCredential(req.headers.authorization)) throw new FouladError("forbidden", "API and AI connection credentials cannot use the Sedra app API", { reason: "api_credential_not_allowed" })
        ctx = await appActor(req.scope, req.headers.authorization)
        ctx = { ...ctx, actor: withRequestContext(ctx.actor, req.headers as any, req.query as any) }
        if (opts.superAdmin && !ctx.actor.platformAdmin) throw new FouladError("forbidden", "Super admin only")
      }
      let body: any = req.body ?? {}
      if (opts.body) {
        const p = opts.body.safeParse(body)
        if (!p.success) throw new FouladError("invalid_input", "Invalid request", z.treeifyError(p.error))
        body = p.data
      }
      res.setHeader("Cache-Control", "no-store")
      const out = await fn(req, body, ctx, res)
      // A handler that sends its own response (for example a file download) has already responded.
      if (!res.headersSent) res.json(out)
    } catch (e) {
      sendError(res, e)
    }
  }
}
