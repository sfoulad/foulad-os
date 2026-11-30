import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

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
