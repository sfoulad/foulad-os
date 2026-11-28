import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261127235747 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_tenant_member" drop constraint if exists "foulad_tenant_member_tenant_id_actor_type_actor_id_unique";`);
    this.addSql(`alter table if exists "foulad_tenant" drop constraint if exists "foulad_tenant_handle_unique";`);
    this.addSql(`alter table if exists "foulad_platform_admin" drop constraint if exists "foulad_platform_admin_user_id_unique";`);
    this.addSql(`alter table if exists "foulad_api_client" drop constraint if exists "foulad_api_client_key_prefix_unique";`);
    this.addSql(`create table if not exists "foulad_api_client" ("id" text not null, "name" text not null, "kind" text check ("kind" in ('ai_assistant', 'integration', 'gateway')) not null default 'ai_assistant', "key_prefix" text not null, "key_hash" text not null, "scopes" jsonb not null default '{"scopes":[]}', "status" text check ("status" in ('active', 'revoked')) not null default 'active', "last_used_at" timestamptz null, "expires_at" timestamptz null, "created_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_api_client_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_api_client_key_prefix_unique" ON "foulad_api_client" ("key_prefix") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_api_client_deleted_at" ON "foulad_api_client" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_platform_admin" ("id" text not null, "user_id" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_platform_admin_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_platform_admin_user_id_unique" ON "foulad_platform_admin" ("user_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_platform_admin_deleted_at" ON "foulad_platform_admin" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_tenant" ("id" text not null, "handle" text not null, "name" text not null, "status" text check ("status" in ('active', 'suspended')) not null default 'active', "default_currency_code" text not null default 'bhd', "default_locale" text not null default 'en', "supported_locales" jsonb not null default '{"locales":["en","ar"]}', "timezone" text not null default 'Asia/Bahrain', "domains" jsonb not null default '{"hosts":[]}', "theme" jsonb null, "content" jsonb null, "settings" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_tenant_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_tenant_handle_unique" ON "foulad_tenant" ("handle") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_tenant_deleted_at" ON "foulad_tenant" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_tenant_member" ("id" text not null, "tenant_id" text not null, "actor_type" text check ("actor_type" in ('user', 'api_client')) not null, "actor_id" text not null, "role" text check ("role" in ('viewer', 'operator', 'manager', 'owner')) not null default 'viewer', "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_tenant_member_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_tenant_member_tenant_id" ON "foulad_tenant_member" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_tenant_member_actor_id" ON "foulad_tenant_member" ("actor_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_tenant_member_deleted_at" ON "foulad_tenant_member" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_tenant_member_tenant_id_actor_type_actor_id_unique" ON "foulad_tenant_member" ("tenant_id", "actor_type", "actor_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_api_client" cascade;`);

    this.addSql(`drop table if exists "foulad_platform_admin" cascade;`);

    this.addSql(`drop table if exists "foulad_tenant" cascade;`);

    this.addSql(`drop table if exists "foulad_tenant_member" cascade;`);
  }

}
