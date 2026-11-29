import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261129164021 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_registration_invitation" drop constraint if exists "foulad_registration_invitation_code_hash_unique";`);
    this.addSql(`alter table if exists "foulad_phone_verification" drop constraint if exists "foulad_phone_verification_phone_e164_unique";`);
    this.addSql(`alter table if exists "foulad_onboarding_setting" drop constraint if exists "foulad_onboarding_setting_key_unique";`);
    this.addSql(`alter table if exists "foulad_onboarding_application" drop constraint if exists "foulad_onboarding_application_user_id_idempotency_key_unique";`);
    this.addSql(`alter table if exists "foulad_business_verification" drop constraint if exists "foulad_business_verification_tenant_id_unique";`);
    this.addSql(`create table if not exists "foulad_business_verification" ("id" text not null, "tenant_id" text not null, "status" text check ("status" in ('not_started', 'in_progress', 'submitted', 'under_review', 'info_required', 'verified', 'rejected', 'expiring_soon', 'expired', 'suspended', 'revoked')) not null default 'not_started', "country_code" text not null default 'bh', "licence_type" text null, "registration_number" text null, "branch_number" text null, "legal_name_en" text null, "legal_name_ar" text null, "legal_entity_type" text null, "registry" jsonb null, "registry_source" text null, "registry_checked_at" timestamptz null, "authority" jsonb null, "checks" jsonb null, "licence_expires_at" timestamptz null, "grace_until" timestamptz null, "submitted_at" timestamptz null, "submitted_by" text null, "verified_at" timestamptz null, "last_verified_at" timestamptz null, "decided_by" text null, "decided_at" timestamptz null, "decision_reason" text null, "info_request" jsonb null, "expiry_notified" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_business_verification_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_business_verification_tenant_id_unique" ON "foulad_business_verification" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_business_verification_deleted_at" ON "foulad_business_verification" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_onboarding_application" ("id" text not null, "user_id" text not null, "status" text check ("status" in ('draft', 'provisioning', 'provisioned', 'failed', 'abandoned')) not null default 'draft', "data" jsonb null, "terms" jsonb null, "idempotency_key" text null, "request_hash" text null, "tenant_id" text null, "error" jsonb null, "provisioning_started_at" timestamptz null, "provisioned_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_onboarding_application_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_onboarding_application_user_id" ON "foulad_onboarding_application" ("user_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_onboarding_application_deleted_at" ON "foulad_onboarding_application" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_onboarding_application_user_id_idempotency_key_unique" ON "foulad_onboarding_application" ("user_id", "idempotency_key") WHERE idempotency_key IS NOT NULL AND deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_onboarding_setting" ("id" text not null, "key" text not null, "value" jsonb not null, "updated_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_onboarding_setting_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_onboarding_setting_key_unique" ON "foulad_onboarding_setting" ("key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_onboarding_setting_deleted_at" ON "foulad_onboarding_setting" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_onboarding_setting_revision" ("id" text not null, "key" text not null, "value" jsonb not null, "previous" jsonb null, "changed_by" text not null, "reason" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_onboarding_setting_revision_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_onboarding_setting_revision_key" ON "foulad_onboarding_setting_revision" ("key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_onboarding_setting_revision_deleted_at" ON "foulad_onboarding_setting_revision" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_phone_verification" ("id" text not null, "user_id" text not null, "phone_e164" text not null, "country_code" text null, "provider" text not null, "provider_subject" text null, "status" text check ("status" in ('active', 'replaced', 'revoked')) not null default 'active', "verified_at" timestamptz not null, "replaced_at" timestamptz null, "reason" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_phone_verification_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_phone_verification_user_id" ON "foulad_phone_verification" ("user_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_phone_verification_phone_e164" ON "foulad_phone_verification" ("phone_e164") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_phone_verification_deleted_at" ON "foulad_phone_verification" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_phone_verification_phone_e164_unique" ON "foulad_phone_verification" ("phone_e164") WHERE status = 'active' AND deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_registration_invitation" ("id" text not null, "code_hash" text not null, "email" text null, "phone_e164" text null, "note" text null, "status" text check ("status" in ('pending', 'used', 'revoked', 'expired')) not null default 'pending', "expires_at" timestamptz not null, "created_by" text not null, "used_by" text null, "used_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_registration_invitation_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_registration_invitation_code_hash_unique" ON "foulad_registration_invitation" ("code_hash") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_registration_invitation_deleted_at" ON "foulad_registration_invitation" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_registry_lookup" ("id" text not null, "country_code" text not null, "registration_number" text not null, "branch_number" text null, "provider" text not null, "outcome" text check ("outcome" in ('found', 'not_found', 'unavailable', 'manual_only')) not null, "result" jsonb null, "fetched_at" timestamptz not null, "expires_at" timestamptz not null, "requested_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_registry_lookup_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_registry_lookup_deleted_at" ON "foulad_registry_lookup" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_registry_lookup_country_code_registration_number_branch_number" ON "foulad_registry_lookup" ("country_code", "registration_number", "branch_number") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_verification_document" ("id" text not null, "verification_id" text not null, "tenant_id" text not null, "requirement_key" text not null, "status" text check ("status" in ('uploaded', 'accepted', 'rejected', 'superseded')) not null default 'uploaded', "content_type" text not null, "size" integer not null, "sha256" text not null, "filename" text null, "sealed" text not null, "key_id" text not null, "uploaded_by" text not null, "reviewed_by" text null, "review_note" text null, "retention_until" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_verification_document_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_verification_document_verification_id" ON "foulad_verification_document" ("verification_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_verification_document_tenant_id" ON "foulad_verification_document" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_verification_document_deleted_at" ON "foulad_verification_document" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_verification_event" ("id" text not null, "verification_id" text not null, "tenant_id" text not null, "kind" text not null, "from_status" text null, "to_status" text null, "actor_type" text check ("actor_type" in ('user', 'platform_admin', 'system')) not null, "actor_id" text null, "reason" text null, "evidence" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_verification_event_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_verification_event_verification_id" ON "foulad_verification_event" ("verification_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_verification_event_tenant_id" ON "foulad_verification_event" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_verification_event_deleted_at" ON "foulad_verification_event" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_business_verification" cascade;`);

    this.addSql(`drop table if exists "foulad_onboarding_application" cascade;`);

    this.addSql(`drop table if exists "foulad_onboarding_setting" cascade;`);

    this.addSql(`drop table if exists "foulad_onboarding_setting_revision" cascade;`);

    this.addSql(`drop table if exists "foulad_phone_verification" cascade;`);

    this.addSql(`drop table if exists "foulad_registration_invitation" cascade;`);

    this.addSql(`drop table if exists "foulad_registry_lookup" cascade;`);

    this.addSql(`drop table if exists "foulad_verification_document" cascade;`);

    this.addSql(`drop table if exists "foulad_verification_event" cascade;`);
  }

}
