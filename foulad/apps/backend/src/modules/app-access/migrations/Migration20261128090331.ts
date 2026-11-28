import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261128090331 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_push_device" drop constraint if exists "foulad_push_device_token_unique";`);
    this.addSql(`alter table if exists "foulad_invitation" drop constraint if exists "foulad_invitation_code_hash_unique";`);
    this.addSql(`alter table if exists "foulad_app_session" drop constraint if exists "foulad_app_session_refresh_hash_unique";`);
    this.addSql(`alter table if exists "foulad_app_identity" drop constraint if exists "foulad_app_identity_provider_subject_unique";`);
    this.addSql(`create table if not exists "foulad_app_identity" ("id" text not null, "provider" text check ("provider" in ('apple', 'google', 'dev')) not null, "subject" text not null, "email" text null, "email_verified" boolean not null default false, "is_private_relay" boolean not null default false, "user_id" text not null, "display_name" text null, "last_login_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_app_identity_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_identity_user_id" ON "foulad_app_identity" ("user_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_identity_deleted_at" ON "foulad_app_identity" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_app_identity_provider_subject_unique" ON "foulad_app_identity" ("provider", "subject") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_app_session" ("id" text not null, "user_id" text not null, "refresh_hash" text not null, "expires_at" timestamptz not null, "revoked_at" timestamptz null, "device_name" text null, "provider" text not null, "last_used_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_app_session_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_session_user_id" ON "foulad_app_session" ("user_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_app_session_refresh_hash_unique" ON "foulad_app_session" ("refresh_hash") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_session_deleted_at" ON "foulad_app_session" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_invitation" ("id" text not null, "code_hash" text not null, "email" text null, "tenant_id" text not null, "vendor_id" text null, "role" text check ("role" in ('viewer', 'operator', 'manager', 'owner')) not null, "status" text check ("status" in ('pending', 'accepted', 'revoked', 'expired')) not null default 'pending', "expires_at" timestamptz not null, "invited_by" text not null, "accepted_by" text null, "accepted_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_invitation_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_invitation_code_hash_unique" ON "foulad_invitation" ("code_hash") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_invitation_tenant_id" ON "foulad_invitation" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_invitation_deleted_at" ON "foulad_invitation" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_push_device" ("id" text not null, "user_id" text not null, "platform" text check ("platform" in ('ios')) not null default 'ios', "token" text not null, "environment" text check ("environment" in ('sandbox', 'production')) not null default 'production', "app_version" text null, "enabled" boolean not null default true, "last_seen_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_push_device_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_push_device_user_id" ON "foulad_push_device" ("user_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_push_device_token_unique" ON "foulad_push_device" ("token") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_push_device_deleted_at" ON "foulad_push_device" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_vendor_application" ("id" text not null, "applicant_user_id" text not null, "applicant_email" text null, "kind" text check ("kind" in ('own_store', 'marketplace_vendor')) not null, "target_tenant_id" text null, "business_name" text not null, "business_name_ar" text null, "category" text null, "description" text null, "phone" text null, "website" text null, "instagram" text null, "commercial_registration" text null, "status" text check ("status" in ('pending', 'approved', 'rejected', 'withdrawn')) not null default 'pending', "decided_by" text null, "decided_at" timestamptz null, "decision_note" text null, "result" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_vendor_application_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_vendor_application_applicant_user_id" ON "foulad_vendor_application" ("applicant_user_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_vendor_application_deleted_at" ON "foulad_vendor_application" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_app_identity" cascade;`);

    this.addSql(`drop table if exists "foulad_app_session" cascade;`);

    this.addSql(`drop table if exists "foulad_invitation" cascade;`);

    this.addSql(`drop table if exists "foulad_push_device" cascade;`);

    this.addSql(`drop table if exists "foulad_vendor_application" cascade;`);
  }

}
