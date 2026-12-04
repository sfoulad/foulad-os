import { z } from "zod"
import { defineCapability } from "../registry"
import { erpSyncStatus, previewRetryFailed, retryFailedErpEvents } from "../erp/outbox"

/**
 * Accounting sync with the ERP ledger (ADR 0021), behind SEDRA_ERP_SYNC (unlisted and refused while it is off).
 * Merchant scope: the business's own managers and owners (and platform admins, who hold owner in any business).
 * MCP parity: both are MCP tools when the flag is on; retry_failed is sensitive, so every caller (person or AI)
 * gets an approval request that a manager or owner decides in the Sedra app.
 */
const eventId = z.string().min(3).max(200).regex(/^(ord|pay)_[A-Za-z0-9_]+:(invoiced|captured)$/)

defineCapability({
  name: "accounting.sync_status",
  title: "Accounting sync status",
  description: "Shows whether the business's sales are reaching its accounting ledger: the ledger provisioning state (none, requested, provisioning, ready, suspended, failed), the financial event outbox counts (pending, sent, applied, dead letter) and the last error reason code. Read-only; contains no customer data.",
  action: "read",
  scope: "reports:read",
  minRole: "manager",
  tenantScoped: true,
  feature: "erp_sync",
  input: z.object({}).strict(),
  handler: async (ctx) => erpSyncStatus(ctx.container, ctx.tenantId!),
})

defineCapability({
  name: "accounting.retry_failed",
  title: "Retry failed accounting events",
  description: "Puts the business's dead-lettered accounting events (all, or the listed event ids) back in the outbox for delivery. Always needs a manager's or owner's approval in the Sedra app; the ledger never posts an event twice.",
  action: "sensitive",
  // No accounting write scope exists; re-delivering order and payment events is an orders write.
  scope: "orders:write",
  minRole: "manager",
  tenantScoped: true,
  feature: "erp_sync",
  input: z.object({ event_ids: z.array(eventId).max(100).optional() }).strict(),
  preview: async (ctx, input) => previewRetryFailed(ctx.container, ctx.tenantId!, input.event_ids),
  handler: async (ctx, input) => retryFailedErpEvents(ctx.container, ctx.tenantId!, input.event_ids),
})
