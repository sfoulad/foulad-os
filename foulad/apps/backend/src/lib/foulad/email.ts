import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { FouladError } from "./errors"

/**
 * Transactional email (sign-in codes, order and booking notifications) through a replaceable provider adapter.
 * Marketing email is never sent from here.
 *
 * Providers, chosen by configuration only (SEDRA_EMAIL_PROVIDER, or the first one fully configured):
 * - "cloudflare": Cloudflare Email Service REST API on our existing Cloudflare account.
 *   Needs CLOUDFLARE_EMAIL_ACCOUNT_ID, CLOUDFLARE_EMAIL_API_TOKEN and SEDRA_EMAIL_FROM (an address on an onboarded
 *   sending domain). Sending to any customer needs the Workers Paid plan; on Workers Free it only reaches verified
 *   destination addresses, which is enough for testing.
 * - "resend": Resend HTTP API (free tier). Needs RESEND_API_KEY and SEDRA_EMAIL_FROM.
 * Without a provider, development logs the message (with the sign-in code) to the server log, and production
 * refuses, so nothing is lost silently.
 */
type Provider = "cloudflare" | "resend"
const ready: Record<Provider, () => boolean> = {
  cloudflare: () => !!(process.env.CLOUDFLARE_EMAIL_ACCOUNT_ID && process.env.CLOUDFLARE_EMAIL_API_TOKEN && process.env.SEDRA_EMAIL_FROM),
  resend: () => !!(process.env.RESEND_API_KEY && process.env.SEDRA_EMAIL_FROM),
}
export function emailProvider(): Provider | null {
  const want = process.env.SEDRA_EMAIL_PROVIDER as Provider | undefined
  if (want && ready[want]?.()) return want
  return (["cloudflare", "resend"] as Provider[]).find((p) => ready[p]()) ?? null
}
export const emailConfigured = () => emailProvider() !== null

type Msg = { to: string; subject: string; text: string; html?: string; devCode?: string }

async function viaCloudflare(m: Msg) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_EMAIL_ACCOUNT_ID}/email/sending/send`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.CLOUDFLARE_EMAIL_API_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ from: process.env.SEDRA_EMAIL_FROM, to: m.to, subject: m.subject, text: m.text, ...(m.html ? { html: m.html } : {}) }),
    signal: AbortSignal.timeout(10_000),
  })
  const j: any = await r.json().catch(() => null)
  if (r.ok && j?.success !== false) return
  const code = j?.errors?.[0]?.code
  // 10208: the Workers Free plan only delivers to verified destination addresses.
  const reason = code === 10208 ? "recipient_plan_restricted" : r.status === 429 ? "rate_limited" : "email_failed"
  throw new FouladError("conflict", reason === "rate_limited" ? "Too many emails right now. Try again in a minute." : "The email could not be sent. Try again in a minute.", { reason, status: r.status, provider: "cloudflare", provider_code: code ?? null })
}

async function viaResend(m: Msg) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: process.env.SEDRA_EMAIL_FROM, to: [m.to], subject: m.subject, text: m.text, ...(m.html ? { html: m.html } : {}) }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!r.ok) throw new FouladError("conflict", "The email could not be sent. Try again in a minute.", { reason: "email_failed", status: r.status, provider: "resend" })
}

export async function sendEmail(c: any, m: Msg): Promise<"email" | "dev_log"> {
  const p = emailProvider()
  if (p === "cloudflare") { await viaCloudflare(m); return "email" }
  if (p === "resend") { await viaResend(m); return "email" }
  if (process.env.NODE_ENV === "production") throw new FouladError("conflict", "Email is not available yet", { reason: "email_not_configured" })
  c.resolve(ContainerRegistrationKeys.LOGGER).info(`[sedra:dev-email] to=${m.to} subject="${m.subject}"${m.devCode ? ` code=${m.devCode}` : ""}`)
  return "dev_log"
}
