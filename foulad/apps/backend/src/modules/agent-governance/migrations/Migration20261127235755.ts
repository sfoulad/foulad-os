import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261127235755 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_idempotency_record" drop constraint if exists "foulad_idempotency_record_actor_id_key_unique";`);
    this.addSql(`create table if not exists "foulad_approval_request" ("id" text not null, "tenant_id" text not null, "capability" text not null, "input" jsonb not null, "preview" jsonb null, "reason" text null, "requested_by_type" text not null, "requested_by_id" text not null, "status" text check ("status" in ('pending', 'approved', 'rejected', 'executed', 'failed', 'expired')) not null default 'pending', "decided_by" text null, "decided_at" timestamptz null, "result" jsonb null, "expires_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_approval_request_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_approval_request_tenant_id" ON "foulad_approval_request" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_approval_request_deleted_at" ON "foulad_approval_request" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_audit_log" ("id" text not null, "actor_type" text not null, "actor_id" text not null, "tenant_id" text null, "capability" text not null, "action_class" text check ("action_class" in ('read', 'write', 'sensitive')) not null, "status" text check ("status" in ('success', 'denied', 'failed', 'pending_approval', 'dry_run', 'replayed')) not null, "channel" text not null default 'api', "input_redacted" jsonb null, "result_summary" jsonb null, "error" text null, "request_id" text null, "idempotency_key" text null, "duration_ms" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_audit_log_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_audit_log_actor_id" ON "foulad_audit_log" ("actor_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_audit_log_tenant_id" ON "foulad_audit_log" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_audit_log_capability" ON "foulad_audit_log" ("capability") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_audit_log_deleted_at" ON "foulad_audit_log" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_idempotency_record" ("id" text not null, "actor_id" text not null, "key" text not null, "capability" text not null, "request_hash" text not null, "response" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_idempotency_record_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_idempotency_record_deleted_at" ON "foulad_idempotency_record" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_idempotency_record_actor_id_key_unique" ON "foulad_idempotency_record" ("actor_id", "key") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_approval_request" cascade;`);

    this.addSql(`drop table if exists "foulad_audit_log" cascade;`);

    this.addSql(`drop table if exists "foulad_idempotency_record" cascade;`);
  }

}
