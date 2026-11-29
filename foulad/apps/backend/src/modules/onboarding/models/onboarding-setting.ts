import { model } from "@medusajs/framework/utils"

/** Platform onboarding policy (registration mode, free-business limit, countries, enforcement). Platform Admin only. */
export const OnboardingSetting = model.define("foulad_onboarding_setting", {
  id: model.id({ prefix: "oset" }).primaryKey(),
  key: model.text().unique(),
  value: model.json(),
  updated_by: model.text().nullable(),
})

/** Every change to a policy setting, kept for history. */
export const OnboardingSettingRevision = model.define("foulad_onboarding_setting_revision", {
  id: model.id({ prefix: "osrev" }).primaryKey(),
  key: model.text().index(),
  value: model.json(),
  previous: model.json().nullable(),
  changed_by: model.text(),
  reason: model.text().nullable(),
})
