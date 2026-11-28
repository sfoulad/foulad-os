import { model } from "@medusajs/framework/utils"

/** Heartbeat of Foulad background jobs (exposed to operators and AI via jobs.status). */
export const JobRun = model.define("foulad_job_run", {
  id: model.id({ prefix: "job" }).primaryKey(),
  name: model.text().unique(),
  status: model.enum(["running", "succeeded", "failed"]),
  last_started_at: model.dateTime(),
  last_finished_at: model.dateTime().nullable(),
  runs: model.number().default(0),
  details: model.json().nullable(),
})
