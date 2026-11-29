import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "zod"
import { appActor } from "../../../lib/foulad/app-auth"
import { FouladError } from "../../../lib/foulad/errors"
import { sendError } from "../../../lib/foulad/http"
import { rateLimit } from "../../../lib/foulad/rate-limit"
import { withRequestContext, type Actor } from "../../../lib/foulad/authz"

export type AppCtx = { actor: Actor; sessionId: string }

/** Wraps an app endpoint: per-IP rate limit, optional session auth, Zod body validation, uniform errors. */
export function appRoute<T extends z.ZodTypeAny>(
  opts: { auth?: boolean; body?: T; superAdmin?: boolean; limit?: number },
  fn: (req: MedusaRequest, body: z.infer<T>, ctx: AppCtx | null) => Promise<any>
) {
  return async (req: MedusaRequest, res: MedusaResponse) => {
    try {
      const ip = String(req.headers["cf-connecting-ip"] ?? req.headers["x-forwarded-for"] ?? req.ip ?? "").split(",")[0]
      if (!rateLimit(`app:${req.path}:${ip}`, opts.limit ?? 120).allowed) throw new FouladError("rate_limited", "Too many requests")
      let ctx: AppCtx | null = null
      if (opts.auth !== false) {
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
      res.json(await fn(req, body, ctx))
    } catch (e) {
      sendError(res, e)
    }
  }
}
