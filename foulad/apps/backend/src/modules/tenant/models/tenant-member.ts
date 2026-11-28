import { model } from "@medusajs/framework/utils"

/** Grants an actor (Medusa admin user or Foulad API client) a role in one tenant. */
export const TenantMember = model
  .define("foulad_tenant_member", {
    id: model.id({ prefix: "tmem" }).primaryKey(),
    tenant_id: model.text().index(),
    actor_type: model.enum(["user", "api_client"]),
    actor_id: model.text().index(),
    role: model.enum(["viewer", "operator", "manager", "owner"]).default("viewer"),
    // Set for marketplace vendors: the member only sees this vendor's products and order lines.
    vendor_id: model.text().nullable(),
  })
  .indexes([{ on: ["tenant_id", "actor_type", "actor_id"], unique: true }])
