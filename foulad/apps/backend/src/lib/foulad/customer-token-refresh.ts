import jwt from "jsonwebtoken"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { anchorOf, mintCustomerToken } from "./customer-auth"

/**
 * POST /auth/token/refresh for Sedra customer tokens (ADR 0018). Medusa's stock refresh re-mints a token without
 * custom claims, which would drop `auth_time` (when the person really signed in), `sedra_amr` (how) and `sf_since` (a
 * phone session's step-up). For a valid customer bearer token that carries `auth_time`, this answers instead and KEEPS both claims,
 * so neither a "recent sign-in" check nor the phone-session window can be renewed by refreshing. Anything else
 * (admin users, tokens without the claim, sessions) goes to Medusa's route unchanged.
 */
export async function customerTokenRefresh(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  try {
    const raw = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "")
    if (!raw) return next()
    const { http } = (req.scope as any).resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig
    let t: any
    try { t = jwt.verify(raw, http.jwtSecret, { ...(http.jwtVerifyOptions ?? {}) }) } catch { return next() }
    if (t?.actor_type !== "customer" || !t.actor_id || !t.auth_identity_id || !Number.isFinite(Number(t.auth_time))) return next()
    const ai = await (req.scope as any).resolve(Modules.AUTH).retrieveAuthIdentity(t.auth_identity_id, { relations: ["provider_identities"] }).catch(() => null)
    // The sign-in method must still exist and still belong to this account (a removed method cannot refresh).
    if (!ai || ai.app_metadata?.customer_id !== t.actor_id) return res.status(401).json({ type: "unauthorized", message: "Unauthorized" })
    const out = mintCustomerToken(req.scope, t.actor_id, ai.id, String(t.auth_provider ?? ""), { auth_time: Number(t.auth_time), sf_since: Number(t.sf_since) || anchorOf(ai.provider_identities?.find((p: any) => anchorOf(p) !== null)) || null, ...(typeof t.sedra_amr === "string" ? { sedra_amr: t.sedra_amr } : {}) })
    return res.json({ token: out.token })
  } catch (e) {
    return next(e)
  }
}
