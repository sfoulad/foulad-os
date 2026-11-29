import { model } from "@medusajs/framework/utils"

/** A verified Apple/Google identity mapped to a Medusa user (no passwords stored). */
export const AppIdentity = model
  .define("foulad_app_identity", {
    id: model.id({ prefix: "aid" }).primaryKey(),
    provider: model.enum(["apple", "google", "dev", "phone", "email"]),
    subject: model.text(),
    email: model.text().nullable(),
    email_verified: model.boolean().default(false),
    is_private_relay: model.boolean().default(false),
    user_id: model.text().index(),
    display_name: model.text().nullable(),
    last_login_at: model.dateTime().nullable(),
  })
  .indexes([{ on: ["provider", "subject"], unique: true }])
