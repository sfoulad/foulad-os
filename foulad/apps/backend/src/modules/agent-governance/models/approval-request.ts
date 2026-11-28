import { model } from "@medusajs/framework/utils"

/** A sensitive operation proposed by an agent, executed only after a human approves it. */
export const ApprovalRequest = model.define("foulad_approval_request", {
  id: model.id({ prefix: "apr" }).primaryKey(),
  tenant_id: model.text().index(),
  vendor_id: model.text().nullable(),
  capability: model.text(),
  input: model.json(),
  preview: model.json().nullable(),
  reason: model.text().nullable(),
  requested_by_type: model.text(),
  requested_by_id: model.text(),
  status: model
    .enum(["pending", "approved", "rejected", "executed", "failed", "expired"])
    .default("pending"),
  decided_by: model.text().nullable(),
  decided_at: model.dateTime().nullable(),
  result: model.json().nullable(),
  expires_at: model.dateTime(),
})
