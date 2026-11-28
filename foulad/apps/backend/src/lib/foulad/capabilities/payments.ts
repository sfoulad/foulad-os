import { z } from "zod"
import { defineCapability } from "../registry"
import { listAccounts, merchantPaymentSummary } from "../merchant-payments"
import { billingOverview } from "../billing"

/**
 * Read-only payment and billing tools for the Agent API and MCP. Connecting gateways and entering
 * credentials is deliberately NOT available to AI assistants: it happens only in the Sedra app by an owner,
 * and secrets are never returned by any tool.
 */
const period = z.object({ from: z.iso.datetime().optional(), to: z.iso.datetime().optional() }).strict()
const range = (i: { from?: string; to?: string }, days: number) => {
  const to = i.to ? new Date(i.to) : new Date()
  return { from: i.from ? new Date(i.from) : new Date(to.getTime() - days * 864e5), to }
}

defineCapability({
  name: "payments.accounts.list", title: "List payment gateway accounts",
  description: "The business's connected payment gateways with mode (sandbox/live), status and which credential fields are set. Credential values are never returned.",
  action: "read", scope: "orders:read", minRole: "manager", tenantScoped: true, input: z.object({}).strict(),
  handler: async (ctx) => ({ accounts: (await listAccounts(ctx.container, ctx.tenantId!)).map(({ config: _c, ...a }) => a) }),
})

defineCapability({
  name: "payments.summary", title: "Payments received",
  description: "Customer payments this business received in a period, by currency and provider (authorized, captured, refunded, net). Merchant money, not Sedra revenue; sandbox payments are test data. Default: last 30 days.",
  action: "read", scope: "reports:read", minRole: "manager", tenantScoped: true, input: period,
  handler: async (ctx, i) => merchantPaymentSummary(ctx.container, ctx.tenantId!, range(i, 30)),
})

defineCapability({
  name: "billing.get", title: "Sedra subscription",
  description: "The business's Sedra plan, price, subscription status and recent Sedra invoices. Separate from customer payments.",
  action: "read", scope: "reports:read", minRole: "manager", tenantScoped: true, input: z.object({}).strict(),
  handler: async (ctx) => billingOverview(ctx.container, ctx.tenantId!),
})
