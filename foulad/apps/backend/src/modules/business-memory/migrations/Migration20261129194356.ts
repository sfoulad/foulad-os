import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261129194356 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_memory_entry" drop constraint if exists "foulad_memory_entry_tenant_id_key_unique";`);
    this.addSql(`create table if not exists "foulad_business_activity" ("id" text not null, "tenant_id" text not null, "entity_type" text check ("entity_type" in ('memory', 'objective', 'decision', 'handoff')) not null, "entity_id" text null, "action" text not null, "summary" text not null, "details" jsonb null, "actor_type" text check ("actor_type" in ('person', 'assistant', 'system')) not null, "actor_id" text not null, "actor_label" text null, "channel" text not null, "request_id" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_business_activity_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_business_activity_tenant_id" ON "foulad_business_activity" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_business_activity_deleted_at" ON "foulad_business_activity" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_business_decision" ("id" text not null, "tenant_id" text not null, "version" integer not null default 1, "title" text not null, "statement" text not null, "rationale" text null, "alternatives" jsonb null, "reversible" boolean not null default true, "objective_id" text null, "status" text check ("status" in ('proposed', 'decided', 'rejected', 'superseded')) not null default 'proposed', "proposed_by_type" text check ("proposed_by_type" in ('person', 'assistant', 'system')) not null, "proposed_by_id" text not null, "proposed_by_label" text null, "proposed_channel" text not null, "decided_by" text null, "decided_at" timestamptz null, "decision_note" text null, "supersedes_id" text null, "redactions" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_business_decision_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_business_decision_tenant_id" ON "foulad_business_decision" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_business_decision_deleted_at" ON "foulad_business_decision" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_business_decision_tenant_id_status" ON "foulad_business_decision" ("tenant_id", "status") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_business_objective" ("id" text not null, "tenant_id" text not null, "version" integer not null default 1, "title" text not null, "description" text null, "metric" text null, "unit" text null, "baseline_value" real null, "target_value" real null, "current_value" real null, "due_date" timestamptz null, "priority" text check ("priority" in ('low', 'normal', 'high')) not null default 'normal', "status" text check ("status" in ('proposed', 'active', 'achieved', 'abandoned')) not null default 'proposed', "progress_note" text null, "source_type" text check ("source_type" in ('person', 'assistant', 'system')) not null, "source_actor_id" text not null, "source_label" text null, "source_channel" text not null, "status_changed_by" text null, "status_changed_at" timestamptz null, "redactions" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_business_objective_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_business_objective_tenant_id" ON "foulad_business_objective" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_business_objective_deleted_at" ON "foulad_business_objective" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_business_objective_tenant_id_status" ON "foulad_business_objective" ("tenant_id", "status") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_memory_entry" ("id" text not null, "tenant_id" text not null, "lineage_id" text not null, "version" integer not null default 1, "key" text null, "kind" text check ("kind" in ('fact', 'preference', 'context', 'lesson')) not null default 'fact', "topic" text null, "title" text not null, "body" text not null, "tags" jsonb null, "status" text check ("status" in ('active', 'superseded', 'archived')) not null default 'active', "source_type" text check ("source_type" in ('person', 'assistant', 'system')) not null, "source_actor_id" text not null, "source_label" text null, "source_channel" text not null, "source_request_id" text null, "redactions" jsonb null, "expires_at" timestamptz null, "archived_reason" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_memory_entry_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_memory_entry_tenant_id" ON "foulad_memory_entry" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_memory_entry_lineage_id" ON "foulad_memory_entry" ("lineage_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_memory_entry_deleted_at" ON "foulad_memory_entry" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_memory_entry_tenant_id_status" ON "foulad_memory_entry" ("tenant_id", "status") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_memory_entry_tenant_id_key_unique" ON "foulad_memory_entry" ("tenant_id", "key") WHERE status = 'active' AND key IS NOT NULL AND deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_business_activity" cascade;`);

    this.addSql(`drop table if exists "foulad_business_decision" cascade;`);

    this.addSql(`drop table if exists "foulad_business_objective" cascade;`);

    this.addSql(`drop table if exists "foulad_memory_entry" cascade;`);
  }

}
