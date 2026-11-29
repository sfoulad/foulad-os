import { model } from "@medusajs/framework/utils"

/**
 * A task: who does what by when, with dependencies, priority, progress and blockers. executor tells who carries it
 * out: the merchant's team (person), an assistant in a conversation (assistant) or a Sedra scheduled job (scheduled).
 * Sedra never claims an assistant works in the background: assistant tasks advance only when an assistant is used.
 */
export const BusinessAssignment = model
  .define("foulad_business_assignment", {
    id: model.id({ prefix: "asg" }).primaryKey(),
    tenant_id: model.text().index(),
    version: model.number().default(1),
    plan_id: model.text().nullable(),
    objective_id: model.text().nullable(),
    title: model.text(),
    detail: model.text().nullable(),
    executor: model.enum(["person", "assistant", "scheduled"]).default("person"),
    /** user id, AI connection id, or a role name ("owner", "manager") for team tasks. */
    assignee_type: model.enum(["person", "assistant", "role", "unassigned"]).default("unassigned"),
    assignee_id: model.text().nullable(),
    priority: model.enum(["low", "normal", "high", "urgent"]).default("normal"),
    status: model.enum(["todo", "in_progress", "blocked", "done", "cancelled"]).default("todo"),
    progress: model.number().default(0),
    blocker: model.text().nullable(),
    /** Ids of assignments that must be done first. */
    depends_on: model.json().nullable(),
    due_at: model.dateTime().nullable(),
    completed_at: model.dateTime().nullable(),
    result_note: model.text().nullable(),
    /** Links to execution records: [{ type: "approval" | "capability" | "website_draft" | ..., id?, note? }]. */
    refs: model.json().nullable(),
    source_type: model.enum(["person", "assistant", "system"]),
    source_actor_id: model.text(),
    source_label: model.text().nullable(),
    source_channel: model.text(),
    redactions: model.json().nullable(),
  })
  .indexes([{ on: ["tenant_id", "status"] }, { on: ["plan_id"] }])
