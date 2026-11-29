import crypto from "crypto"
import { AbstractPaymentProvider, MedusaError, PaymentActions, PaymentSessionStatus } from "@medusajs/framework/utils"
import type {
  AuthorizePaymentInput, AuthorizePaymentOutput, CancelPaymentInput, CancelPaymentOutput, CapturePaymentInput, CapturePaymentOutput,
  DeletePaymentInput, DeletePaymentOutput, GetPaymentStatusInput, GetPaymentStatusOutput, InitiatePaymentInput, InitiatePaymentOutput,
  ProviderWebhookPayload, RefundPaymentInput, RefundPaymentOutput, RetrievePaymentInput, RetrievePaymentOutput, UpdatePaymentInput,
  UpdatePaymentOutput, WebhookActionResult,
} from "@medusajs/framework/types"
import { gatewayOf, type GatewayStatus, type Mode } from "../../lib/foulad/gateways"
import { rootContainer } from "../../lib/foulad/root-container"
import { OFFLINE_METHOD_IDS, assertCheckoutMethod } from "../../lib/foulad/offline-payments"
import {
  PUBLIC_API, accountById, assertReturnUrl, credentialsOf, enabledAccount, lastReturn, liveAllowed, recordEvent, sessionOf, tenantName, tenantOfSession,
} from "../../lib/foulad/gateway-runtime"

/**
 * Merchant payment gateways as Medusa payment providers: pp_{tap|credimax|benefit}[-sandbox]_sedra.
 * Each payment uses the credentials of the business that owns the cart or booking (derived on the server).
 * A payment completes only after server-side confirmation from the provider. Live collection additionally
 * requires a live account and SEDRA_LIVE_PAYMENTS_ENABLED=1 (not authorized yet).
 */
const toStatus = (s: GatewayStatus) =>
  s === "captured" || s === "refunded" || s === "partially_refunded" ? PaymentSessionStatus.CAPTURED
    : s === "authorized" ? PaymentSessionStatus.AUTHORIZED
    : s === "failed" ? PaymentSessionStatus.ERROR
    : s === "canceled" ? PaymentSessionStatus.CANCELED
    : PaymentSessionStatus.PENDING
/** Medusa passes BigNumber objects or raw values; providers need plain major-unit numbers. */
const num = (v: any): number => {
  if (v === null || v === undefined) return NaN
  if (typeof v === "number") return v
  if (typeof v === "string") return Number(v)
  if (typeof v.numeric === "number") return v.numeric
  if (v.value !== undefined) return Number(v.value)
  return Number(v.toString?.())
}
const fail = (msg: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, msg)

function make(gatewayId: "tap" | "credimax" | "benefit", mode: Mode) {
  return class extends AbstractPaymentProvider<Record<string, unknown>> {
    static identifier = mode === "sandbox" ? `${gatewayId}-sandbox` : gatewayId
    private gw = gatewayOf(gatewayId)!

    private async ctxFor(data: any) {
      const c = rootContainer()
      const account = await accountById(c, data.account_id)
      if (account.mode !== mode || account.provider !== gatewayId) throw fail("Payment account does not match this provider")
      return { c, account, creds: credentialsOf(account) }
    }

    async initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
      const c = rootContainer()
      const sessionId = (input.context as any)?.idempotency_key as string
      if (!sessionId) throw fail("Missing payment session")
      if (mode === "live" && !liveAllowed()) throw fail("Live payment collection is not enabled on Sedra")
      const tenantId = await tenantOfSession(c, sessionId)
      const account = await enabledAccount(c, tenantId, gatewayId, mode)
      const returnTo = await assertReturnUrl(c, tenantId, (input.data as any)?.return_url)
      const creds = credentialsOf(account)
      const amount = num(input.amount)
      if (!(amount > 0)) throw fail("Invalid payment amount")
      const currency = String(input.currency_code).toLowerCase()
      const customer: any = (input.context as any)?.customer ?? {}
      const r = await this.gw.createCheckout(creds, mode, {
        reference: sessionId, amount, currency,
        return_url: `${PUBLIC_API()}/sedra/payments/return/${sessionId}`,
        webhook_url: `${PUBLIC_API()}/hooks/payment/${(this.constructor as any).identifier}_sedra`,
        merchant_name: await tenantName(c, tenantId),
        customer: { first_name: customer.first_name, last_name: customer.last_name, email: customer.email ?? (input.data as any)?.email, phone: customer.phone },
        metadata: { sedra_account: account.id },
      })
      await recordEvent(c, account, "checkout_created", { session_id: sessionId, provider_ref: r.provider_ref, amount, currency })
      const redirect = gatewayId === "credimax" ? `${PUBLIC_API()}/sedra/payments/pay/${sessionId}` : r.redirect_url
      return {
        id: r.provider_ref,
        status: PaymentSessionStatus.PENDING,
        data: { gateway: gatewayId, mode, tenant_id: tenantId, account_id: account.id, reference: sessionId, provider_ref: r.provider_ref, redirect_url: redirect, return_url: returnTo, amount, currency_code: currency, ...(r.extra ?? {}) },
      }
    }

    private async status(data: any) {
      const { c, account, creds } = await this.ctxFor(data)
      const returned = await lastReturn(c, account.tenant_id, account.id, data.reference)
      // Tap sends the charge id back; it must be the charge this session created.
      const ref = gatewayId === "tap" && returned?.tap_id && returned.tap_id !== data.provider_ref ? null : data.provider_ref
      if (!ref) return { s: { status: "failed" as GatewayStatus, provider_ref: data.provider_ref, raw_status: "REFERENCE_MISMATCH" }, c, account }
      const s = await this.gw.fetchStatus(creds, mode, ref, { reference: data.reference, returned, extra: data })
      // The provider must confirm the exact amount and currency of this session.
      if ((s.status === "captured" || s.status === "authorized") && ((s.amount && Math.abs(s.amount - Number(data.amount)) > 0.0005) || (s.currency && s.currency !== data.currency_code))) {
        return { s: { ...s, status: "failed" as GatewayStatus, raw_status: "AMOUNT_MISMATCH" }, c, account }
      }
      return { s, c, account }
    }

    async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
      const data: any = input.data ?? {}
      const { s, c, account } = await this.status(data)
      await recordEvent(c, account, "payment_checked", { session_id: data.reference, provider_ref: s.provider_ref, status: s.status, raw_status: s.raw_status ?? null })
      return { status: toStatus(s.status), data: { ...data, gateway_status: s.status, raw_status: s.raw_status ?? null, confirmed_at: new Date().toISOString(), detail: (s as any).detail ?? null } }
    }

    async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput> {
      // Hosted checkouts are purchases (captured at the provider); capture only confirms it.
      const data: any = input.data ?? {}
      const { s } = await this.status(data)
      if (!["captured", "partially_refunded", "refunded"].includes(s.status)) throw fail(`The provider reports this payment as ${s.status}`)
      return { data: { ...data, gateway_status: s.status, captured_at: new Date().toISOString() } }
    }

    async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
      const data: any = input.data ?? {}
      const { c, account, creds } = await this.ctxFor(data)
      const refundRef = `rf${crypto.randomBytes(8).toString("hex")}`
      const amount = num(input.amount)
      if (!(amount > 0) || amount - Number(data.amount) > 0.0005) throw fail("Invalid refund amount")
      const r = await this.gw.refund(creds, mode, data.provider_ref, amount, data.currency_code, { reference: data.detail?.trans_id ?? data.reference, refund_reference: refundRef })
      await recordEvent(c, account, "refund_requested", { session_id: data.reference, provider_ref: data.provider_ref, refund_ref: r.refund_ref, amount, status: r.status })
      if (r.status === "failed") throw fail("The provider declined the refund")
      return { data: { ...data, refunds: [...(data.refunds ?? []), { ref: r.refund_ref, amount, status: r.status, at: new Date().toISOString() }] } }
    }

    async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
      return { data: { ...(input.data ?? {}), canceled_at: new Date().toISOString() } }
    }
    async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
      return { data: input.data }
    }
    async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
      // Amount changes need a new checkout session at the provider.
      const data: any = input.data ?? {}
      if (data.amount !== undefined && Math.abs(num(input.amount) - Number(data.amount)) > 0.0005) throw fail("The amount changed: start the payment again")
      return { data }
    }
    async getPaymentStatus(input: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
      const { s } = await this.status(input.data ?? {})
      return { status: toStatus(s.status), data: input.data }
    }
    async retrievePayment(input: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
      return { data: input.data }
    }

    async getWebhookActionAndData(payload: ProviderWebhookPayload["payload"]): Promise<WebhookActionResult> {
      if (!this.gw.verifyWebhook) return { action: PaymentActions.NOT_SUPPORTED }
      try {
        const c = rootContainer()
        const body: any = payload.data ?? {}
        const sessionId = String(body?.reference?.transaction ?? body?.metadata?.sedra_reference ?? body?.order?.id ?? "")
        const session = sessionId ? await sessionOf(c, sessionId) : null
        if (!session?.data?.account_id) return { action: PaymentActions.NOT_SUPPORTED }
        const { creds } = await this.ctxFor(session.data)
        const v = this.gw.verifyWebhook(creds, payload.headers ?? {}, body)
        if (!v || v.provider_ref !== (session.data as any).provider_ref) return { action: PaymentActions.NOT_SUPPORTED }
        // Webhooks only nudge Sedra; the status is re-read from the provider before anything is recorded.
        const { s } = await this.status(session.data)
        const data = { session_id: session.id, amount: Number((session.data as any).amount) } as any
        if (s.status === "captured") return { action: PaymentActions.SUCCESSFUL, data }
        if (s.status === "authorized") return { action: PaymentActions.AUTHORIZED, data }
        if (s.status === "failed") return { action: PaymentActions.FAILED, data }
        return { action: PaymentActions.NOT_SUPPORTED }
      } catch {
        return { action: PaymentActions.NOT_SUPPORTED }
      }
    }
  }
}

export const TapSandboxProvider = make("tap", "sandbox")
export const TapProvider = make("tap", "live")
export const CredimaxSandboxProvider = make("credimax", "sandbox")
export const CredimaxProvider = make("credimax", "live")
export const BenefitSandboxProvider = make("benefit", "sandbox")
export const BenefitProvider = make("benefit", "live")

/**
 * pp_offline_sedra: cash on delivery, cash at pickup, bank transfer, card terminal and cash in store.
 * Authorizing only records the customer's choice: nothing is paid when the order is placed. Money is recorded
 * later by the business (payments.record), which captures this payment; refunds and reversals are records too.
 * The method must be enabled by the business that owns the cart (checked on the server).
 */
export class OfflinePaymentProvider extends AbstractPaymentProvider<Record<string, unknown>> {
  static identifier = "offline"

  async initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    const c = rootContainer()
    const sessionId = (input.context as any)?.idempotency_key as string
    if (!sessionId) throw fail("Missing payment session")
    const data: any = input.data ?? {}
    const method = String(data.method ?? "")
    if (!(OFFLINE_METHOD_IDS as string[]).includes(method)) throw fail("Unknown offline payment method")
    const tenantId = await tenantOfSession(c, sessionId)
    // Recorded payments (staff, any enabled-or-not method) skip the checkout rules; customers' choices are checked.
    if (!data.recorded) {
      try { await assertCheckoutMethod(c, tenantId, method, sessionId) } catch (e: any) { throw fail(e?.message ?? "Payment method not available") }
    }
    return { id: `off_${sessionId}`, status: PaymentSessionStatus.PENDING, data: { offline: true, method, tenant_id: tenantId, recorded: !!data.recorded, amount: num(input.amount), currency_code: String(input.currency_code).toLowerCase() } }
  }
  async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    // A promise to pay, not a payment: authorized, never captured here.
    return { status: PaymentSessionStatus.AUTHORIZED, data: { ...(input.data ?? {}), authorized_at: new Date().toISOString() } }
  }
  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput> {
    return { data: { ...(input.data ?? {}), last_recorded_at: new Date().toISOString() } }
  }
  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    return { data: { ...(input.data ?? {}), last_refund_recorded_at: new Date().toISOString() } }
  }
  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    return { data: { ...(input.data ?? {}), canceled_at: new Date().toISOString() } }
  }
  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    return { data: input.data }
  }
  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    return { data: { ...(input.data ?? {}), amount: num(input.amount) } }
  }
  async getPaymentStatus(input: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    return { status: PaymentSessionStatus.AUTHORIZED, data: input.data }
  }
  async retrievePayment(input: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
    return { data: input.data }
  }
  async getWebhookActionAndData(): Promise<WebhookActionResult> {
    return { action: PaymentActions.NOT_SUPPORTED }
  }
}
