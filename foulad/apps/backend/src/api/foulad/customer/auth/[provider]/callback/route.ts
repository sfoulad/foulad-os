import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { finishOAuth } from "../../../../../../lib/foulad/customer-oauth"

/** GET (Google) / POST form_post (Apple) /sedra/customer/auth/:provider/callback — completes sign-in and returns to sedra.one/account. */
async function done(req: MedusaRequest, res: MedusaResponse) {
  const p = req.params.provider === "apple" ? "apple" : "google"
  const src: any = req.method === "POST" ? req.body ?? {} : req.query ?? {}
  res.setHeader("Cache-Control", "no-store")
  res.redirect(303, await finishOAuth(req.scope, p, src))
}
export const GET = done
export const POST = done
