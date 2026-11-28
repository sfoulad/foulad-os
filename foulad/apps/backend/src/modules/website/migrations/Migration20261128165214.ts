import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261128165214 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_website_version" drop constraint if exists "foulad_website_version_tenant_id_version_unique";`);
    this.addSql(`alter table if exists "foulad_website" drop constraint if exists "foulad_website_tenant_id_unique";`);
    this.addSql(`alter table if exists "foulad_domain" drop constraint if exists "foulad_domain_hostname_unique";`);
    this.addSql(`create table if not exists "foulad_domain" ("id" text not null, "tenant_id" text not null, "hostname" text not null, "kind" text check ("kind" in ('sedra_subdomain', 'custom')) not null, "status" text check ("status" in ('pending_verification', 'verified', 'provisioning', 'active', 'failed', 'removed')) not null default 'pending_verification', "verification_token" text not null, "is_primary" boolean not null default false, "dns_status" jsonb null, "ssl_status" text null, "provider_ref" text null, "last_checked_at" timestamptz null, "verified_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_domain_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_domain_tenant_id" ON "foulad_domain" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_domain_hostname_unique" ON "foulad_domain" ("hostname") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_domain_deleted_at" ON "foulad_domain" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_website" ("id" text not null, "tenant_id" text not null, "theme_id" text not null, "theme_version" integer not null default 1, "draft" jsonb not null, "published" jsonb null, "published_version" integer not null default 0, "published_at" timestamptz null, "preview_token_hash" text null, "preview_expires_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_website_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_website_tenant_id_unique" ON "foulad_website" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_website_deleted_at" ON "foulad_website" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_website_version" ("id" text not null, "tenant_id" text not null, "version" integer not null, "theme_id" text not null, "theme_version" integer not null, "config" jsonb not null, "published_by" text not null, "note" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_website_version_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_website_version_tenant_id" ON "foulad_website_version" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_website_version_deleted_at" ON "foulad_website_version" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_website_version_tenant_id_version_unique" ON "foulad_website_version" ("tenant_id", "version") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_domain" cascade;`);

    this.addSql(`drop table if exists "foulad_website" cascade;`);

    this.addSql(`drop table if exists "foulad_website_version" cascade;`);
  }

}
