import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import jwt from "jsonwebtoken"
import { assertCustomerTokenCurrent } from "./customer-auth"
import { sendError } from "./http"

/**
 * Server-owned customer metadata. Keys starting with `sedra_` or `foulad_` are written by Sedra only (for example the
 * QA test-identity flag `sedra_qa_identity`, token revocation, account notices and email-conflict records). Medusa's
 * stock store routes let a shopper write `metadata` on their own customer record and addresses, so those writes are
 * refused (400) when they carry such a key. Other metadata keys are untouched.
 */
export const RESERVED_METADATA_KEY = /^(sedra|foulad)_/i

export function reservedMetadataKeys(body: unknown): string[] {
  const meta = (body as any)?.metadata
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return []
  return Object.keys(meta).filter((k) => RESERVED_METADATA_KEY.test(k))
}

export function storeCustomerMetadataGuard(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  if (reservedMetadataKeys((req as any).body).length) {
    res.status(400).json({ type: "invalid_data", message: "Metadata keys starting with sedra_ or foulad_ are reserved." })
    return
  }
  next()
}

/**
 * Stock /store/customers/me* routes: a revoked customer bearer token (support recovery, ADR 0017) is refused there too
 * (401), not only on Sedra's own customer routes. Tokens are verified with the project's JWT secret first; anything
 * that is not a valid customer bearer token is left to Medusa's own authentication. Cookie sessions are not covered.
 */
export async function storeCustomerTokenGuard(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  try {
    const raw = String(req.headers.authorization ?? "")
    if (!/^Bearer\s+/i.test(raw)) return next()
    const { http } = (req.scope as any).resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig
    let claims: any
    try { claims = jwt.verify(raw.replace(/^Bearer\s+/i, ""), http.jwtSecret) } catch { return next() }
    if (claims?.actor_type !== "customer") return next()
    await assertCustomerTokenCurrent(req.scope, String(claims.actor_id), raw)
    next()
  } catch (e) {
    sendError(res, e)
  }
}
