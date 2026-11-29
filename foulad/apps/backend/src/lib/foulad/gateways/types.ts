/**
 * Payment gateway adapters (merchant commerce payments). Each adapter talks to ONE provider with the merchant's
 * own credentials. Sedra never trusts a browser redirect: every payment is confirmed server-to-server
 * (status lookup, signed webhook, or the provider's encrypted response) before an order is completed.
 */
export type Mode = "sandbox" | "live"
export type Creds = Record<string, string>
export type GatewayStatus = "pending" | "authorized" | "captured" | "failed" | "canceled" | "refunded" | "partially_refunded"

export type CheckoutInput = {
  reference: string // Sedra payment session id (unique per attempt)
  amount: number // major units
  currency: string // ISO lower-case
  return_url: string // provider sends the shopper back here (Sedra backend return route)
  webhook_url?: string
  description?: string
  customer?: { first_name?: string; last_name?: string; email?: string; phone?: string }
  merchant_name?: string
  metadata?: Record<string, string>
}
export type CheckoutResult = { provider_ref: string; redirect_url: string; extra?: Record<string, unknown> }
export type StatusResult = { status: GatewayStatus; provider_ref: string; amount?: number; captured?: number; refunded?: number; currency?: string; raw_status?: string; detail?: Record<string, unknown> }
export type RefundResult = { refund_ref: string; status: "refunded" | "pending" | "failed"; raw_status?: string }

export interface Gateway {
  id: "tap" | "credimax" | "benefit"
  /** Cheap authenticated call proving the credentials work (no money moves). */
  testConnection(creds: Creds, mode: Mode): Promise<{ ok: boolean; message?: string }>
  createCheckout(creds: Creds, mode: Mode, i: CheckoutInput): Promise<CheckoutResult>
  /** Server-side truth for one payment. `returned` carries what the provider sent back on return (if any). */
  fetchStatus(creds: Creds, mode: Mode, providerRef: string, ctx: { reference: string; returned?: Record<string, string>; extra?: Record<string, unknown> }): Promise<StatusResult>
  refund(creds: Creds, mode: Mode, providerRef: string, amount: number, currency: string, ctx: { reference: string; note?: string; refund_reference: string }): Promise<RefundResult>
  /** Verifies a webhook and returns which payment it is about, or null when it is not authentic. */
  verifyWebhook?(creds: Creds, headers: Record<string, any>, body: any): { provider_ref: string; reference?: string; status: GatewayStatus; amount?: number } | null
}

export const DECIMALS = (cur: string) => (["bhd", "kwd", "omr", "jod", "tnd", "lyd", "iqd"].includes(cur.toLowerCase()) ? 3 : 2)
export const fixed = (amount: number, cur: string) => Number(amount).toFixed(DECIMALS(cur))

export async function http(url: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(init.timeoutMs ?? 20_000) })
  const text = await res.text()
  let json: any = null
  try { json = text ? JSON.parse(text) : null } catch { json = null }
  return { status: res.status, ok: res.ok, json, text }
}

export class GatewayError extends Error {
  constructor(message: string, public reason: string, public status?: number) { super(message) }
}
