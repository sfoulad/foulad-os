import { model } from "@medusajs/framework/utils"

/**
 * A private supporting document for business verification. Contents are encrypted (AES-256-GCM, bound to the
 * business and requirement) and only served through short-lived signed links to the business owner and Platform
 * Admin reviewers. Never public, never available to MCP clients.
 */
export const VerificationDocument = model.define("foulad_verification_document", {
  id: model.id({ prefix: "vdoc" }).primaryKey(),
  verification_id: model.text().index(),
  tenant_id: model.text().index(),
  requirement_key: model.text(),
  status: model.enum(["uploaded", "accepted", "rejected", "superseded"]).default("uploaded"),
  content_type: model.text(),
  size: model.number(),
  sha256: model.text(),
  filename: model.text().nullable(),
  sealed: model.text(),
  key_id: model.text(),
  uploaded_by: model.text(),
  reviewed_by: model.text().nullable(),
  review_note: model.text().nullable(),
  retention_until: model.dateTime().nullable(),
})
