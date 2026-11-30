import { AGENT_GOVERNANCE_MODULE } from "../../modules/agent-governance"

/** Records start/finish of a background job so operators and agents can monitor it (jobs.status). */
export async function withHeartbeat(container: any, name: string, fn: () => Promise<any>) {
  const gov = container.resolve(AGENT_GOVERNANCE_MODULE)
  let [row] = await gov.listJobRuns({ name }, { take: 1 })
  const started = new Date()
  row = row
    ? await gov.updateJobRuns({ id: row.id, status: "running", last_started_at: started })
    : await gov.createJobRuns({ name, status: "running", last_started_at: started, runs: 0 })
  try {
    const details = await fn()
    await gov.updateJobRuns({ id: row.id, status: "succeeded", last_finished_at: new Date(), runs: (row.runs ?? 0) + 1, details: details ?? null })
  } catch (e: any) {
    // A job may ask to keep state across a failed run (e.keep, e.g. a comparison baseline); it is stored with the error.
    const keep = e && typeof e.keep === "object" && e.keep ? e.keep : {}
    await gov.updateJobRuns({ id: row.id, status: "failed", last_finished_at: new Date(), runs: (row.runs ?? 0) + 1, details: { ...keep, error: String(e?.message ?? e) } })
    throw e
  }
}
