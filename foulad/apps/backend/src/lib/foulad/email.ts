import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { FouladError } from "./errors"
import { isProductionRuntime } from "./runtime-env"

/**
 * Transactional email (sign-in codes, order and booking notifications). Uses the Resend HTTP API when
 * RESEND_API_KEY and SEDRA_EMAIL_FROM are set (free tier is enough to start; no SDK). Without a provider:
 * development logs the message (with the sign-in code) to the server log; production refuses, so nothing is
 * silently lost. Marketing email is never sent from here.
 */
export const emailConfigured = () => !!(process.env.RESEND_API_KEY && process.env.SEDRA_EMAIL_FROM)

export async function sendEmail(c: any, m: { to: string; subject: string; text: string; html?: string; devCode?: string }): Promise<"email" | "dev_log"> {
  if (emailConfigured()) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: process.env.SEDRA_EMAIL_FROM, to: [m.to], subject: m.subject, text: m.text, ...(m.html ? { html: m.html } : {}) }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!r.ok) throw new FouladError("conflict", "The email could not be sent. Try again in a minute.", { reason: "email_failed", status: r.status })
    return "email"
  }
  if (isProductionRuntime()) throw new FouladError("conflict", "Email is not available yet", { reason: "email_not_configured" })
  c.resolve(ContainerRegistrationKeys.LOGGER).info(`[sedra:dev-email] to=${m.to} subject="${m.subject}"${m.devCode ? ` code=${m.devCode}` : ""}`)
  return "dev_log"
}
