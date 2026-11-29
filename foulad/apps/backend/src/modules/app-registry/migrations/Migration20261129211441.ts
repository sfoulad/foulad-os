import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261129211441 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_app_version" drop constraint if exists "foulad_app_version_app_id_version_unique";`);
    this.addSql(`alter table if exists "foulad_app_installation" drop constraint if exists "foulad_app_installation_tenant_id_app_id_unique";`);
    this.addSql(`alter table if exists "foulad_app_delivery" drop constraint if exists "foulad_app_delivery_webhook_id_event_id_unique";`);
    this.addSql(`alter table if exists "foulad_app_credential" drop constraint if exists "foulad_app_credential_installation_id_field_unique";`);
    this.addSql(`alter table if exists "foulad_app" drop constraint if exists "foulad_app_slug_unique";`);
    this.addSql(`create table if not exists "foulad_app" ("id" text not null, "slug" text not null, "name" jsonb not null, "category" text not null, "distribution" text check ("distribution" in ('public', 'private', 'unlisted')) not null default 'private', "owner_tenant_id" text null, "developer" jsonb not null, "status" text check ("status" in ('draft', 'in_review', 'published', 'suspended', 'retired')) not null default 'draft', "latest_version_id" text null, "created_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_app_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_deleted_at" ON "foulad_app" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_app_slug_unique" ON "foulad_app" ("slug") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_app_credential" ("id" text not null, "tenant_id" text not null, "installation_id" text not null, "field" text not null, "secret_box" text not null, "secret_key_id" text not null, "fingerprint" text not null, "updated_by" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_app_credential_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_credential_tenant_id" ON "foulad_app_credential" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_credential_installation_id" ON "foulad_app_credential" ("installation_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_credential_deleted_at" ON "foulad_app_credential" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_app_credential_installation_id_field_unique" ON "foulad_app_credential" ("installation_id", "field") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_app_delivery" ("id" text not null, "tenant_id" text not null, "installation_id" text not null, "webhook_id" text not null, "event" text not null, "event_id" text not null, "payload" jsonb not null, "status" text check ("status" in ('pending', 'succeeded', 'failed', 'dead', 'cancelled')) not null default 'pending', "attempts" integer not null default 0, "next_attempt_at" timestamptz null, "last_status_code" integer null, "last_error" text null, "delivered_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_app_delivery_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_delivery_tenant_id" ON "foulad_app_delivery" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_delivery_installation_id" ON "foulad_app_delivery" ("installation_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_delivery_webhook_id" ON "foulad_app_delivery" ("webhook_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_delivery_deleted_at" ON "foulad_app_delivery" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_app_delivery_webhook_id_event_id_unique" ON "foulad_app_delivery" ("webhook_id", "event_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_delivery_status_next_attempt_at" ON "foulad_app_delivery" ("status", "next_attempt_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_app_grant" ("id" text not null, "tenant_id" text not null, "installation_id" text not null, "kind" text check ("kind" in ('scope', 'event')) not null, "key" text not null, "sensitive" boolean not null default false, "status" text check ("status" in ('granted', 'revoked')) not null default 'granted', "granted_by" text not null, "revoked_by" text null, "revoked_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_app_grant_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_grant_tenant_id" ON "foulad_app_grant" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_grant_installation_id" ON "foulad_app_grant" ("installation_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_grant_deleted_at" ON "foulad_app_grant" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_app_installation" ("id" text not null, "tenant_id" text not null, "app_id" text not null, "app_slug" text not null, "version_id" text not null, "version" text not null, "status" text check ("status" in ('pending_configuration', 'inactive', 'active', 'deactivated', 'suspended', 'uninstalled')) not null default 'pending_configuration', "config" jsonb not null, "api_client_id" text null, "installed_by" text not null, "activated_at" timestamptz null, "deactivated_at" timestamptz null, "uninstalled_at" timestamptz null, "health_status" text check ("health_status" in ('unknown', 'healthy', 'degraded', 'failing')) not null default 'unknown', "health_checked_at" timestamptz null, "health_detail" jsonb null, "last_error" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_app_installation_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_installation_tenant_id" ON "foulad_app_installation" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_installation_app_id" ON "foulad_app_installation" ("app_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_installation_deleted_at" ON "foulad_app_installation" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_app_installation_tenant_id_app_id_unique" ON "foulad_app_installation" ("tenant_id", "app_id") WHERE deleted_at IS NULL AND status <> 'uninstalled';`);

    this.addSql(`create table if not exists "foulad_app_installation_event" ("id" text not null, "tenant_id" text not null, "installation_id" text not null, "kind" text not null, "actor" text null, "detail" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_app_installation_event_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_installation_event_tenant_id" ON "foulad_app_installation_event" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_installation_event_installation_id" ON "foulad_app_installation_event" ("installation_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_installation_event_deleted_at" ON "foulad_app_installation_event" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_app_version" ("id" text not null, "app_id" text not null, "version" text not null, "manifest" jsonb not null, "manifest_hash" text not null, "status" text check ("status" in ('draft', 'submitted', 'approved', 'rejected', 'published', 'deprecated', 'withdrawn')) not null default 'draft', "review" jsonb null, "published_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_app_version_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_version_app_id" ON "foulad_app_version" ("app_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_version_deleted_at" ON "foulad_app_version" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_app_version_app_id_version_unique" ON "foulad_app_version" ("app_id", "version") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_app_webhook" ("id" text not null, "tenant_id" text not null, "installation_id" text not null, "url" text not null, "events" jsonb not null, "secret_box" text not null, "secret_key_id" text not null, "status" text check ("status" in ('active', 'paused', 'disabled')) not null default 'active', "consecutive_failures" integer not null default 0, "disabled_reason" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_app_webhook_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_webhook_tenant_id" ON "foulad_app_webhook" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_webhook_installation_id" ON "foulad_app_webhook" ("installation_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_webhook_deleted_at" ON "foulad_app_webhook" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_app" cascade;`);

    this.addSql(`drop table if exists "foulad_app_credential" cascade;`);

    this.addSql(`drop table if exists "foulad_app_delivery" cascade;`);

    this.addSql(`drop table if exists "foulad_app_grant" cascade;`);

    this.addSql(`drop table if exists "foulad_app_installation" cascade;`);

    this.addSql(`drop table if exists "foulad_app_installation_event" cascade;`);

    this.addSql(`drop table if exists "foulad_app_version" cascade;`);

    this.addSql(`drop table if exists "foulad_app_webhook" cascade;`);
  }

}
