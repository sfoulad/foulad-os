import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261128160138 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_booking" drop constraint if exists "foulad_booking_tenant_id_idempotency_key_unique";`);
    this.addSql(`alter table if exists "foulad_booking" drop constraint if exists "foulad_booking_reference_unique";`);
    this.addSql(`create table if not exists "foulad_booking" ("id" text not null, "tenant_id" text not null, "reference" text not null, "location_id" text not null, "service_id" text not null, "staff_id" text null, "resource_ids" jsonb null, "customer_id" text null, "guest" jsonb null, "starts_at" timestamptz not null, "ends_at" timestamptz not null, "block_starts_at" timestamptz not null, "block_ends_at" timestamptz not null, "status" text check ("status" in ('hold', 'pending_confirmation', 'confirmed', 'checked_in', 'in_progress', 'completed', 'cancelled', 'rescheduled', 'no_show', 'expired')) not null default 'hold', "hold_expires_at" timestamptz null, "price" numeric not null, "currency_code" text not null, "deposit_amount" numeric not null, "paid_amount" numeric not null, "payment_mode" text check ("payment_mode" in ('free', 'pay_at_location', 'deposit', 'full')) not null, "payment_status" text check ("payment_status" in ('not_required', 'unpaid', 'awaiting_payment', 'deposit_paid', 'paid', 'partially_refunded', 'refunded')) not null default 'unpaid', "payment_collection_id" text null, "channel" text not null default 'app', "customer_note" text null, "internal_notes" jsonb null, "policy_snapshot" jsonb null, "rescheduled_from_id" text null, "rescheduled_to_id" text null, "cancellation" jsonb null, "idempotency_key" text null, "created_by" text null, "raw_price" jsonb not null, "raw_deposit_amount" jsonb not null, "raw_paid_amount" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_booking_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_tenant_id" ON "foulad_booking" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_booking_reference_unique" ON "foulad_booking" ("reference") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_location_id" ON "foulad_booking" ("location_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_service_id" ON "foulad_booking" ("service_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_staff_id" ON "foulad_booking" ("staff_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_customer_id" ON "foulad_booking" ("customer_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_starts_at" ON "foulad_booking" ("starts_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_deleted_at" ON "foulad_booking" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_booking_tenant_id_idempotency_key_unique" ON "foulad_booking" ("tenant_id", "idempotency_key") WHERE idempotency_key IS NOT NULL AND deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_booking_allocation" ("id" text not null, "tenant_id" text not null, "booking_id" text not null, "target_type" text check ("target_type" in ('staff', 'resource')) not null, "target_id" text not null, "unit" integer not null default 0, "starts_at" timestamptz not null, "ends_at" timestamptz not null, "active" boolean not null default true, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_booking_allocation_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_allocation_tenant_id" ON "foulad_booking_allocation" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_allocation_booking_id" ON "foulad_booking_allocation" ("booking_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_allocation_target_id" ON "foulad_booking_allocation" ("target_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_allocation_deleted_at" ON "foulad_booking_allocation" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_allocation_target_id_starts_at_ends_at" ON "foulad_booking_allocation" ("target_id", "starts_at", "ends_at") WHERE active = true AND deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_booking_event" ("id" text not null, "tenant_id" text not null, "booking_id" text not null, "type" text not null, "from_status" text null, "to_status" text null, "actor" text null, "data" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_booking_event_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_event_tenant_id" ON "foulad_booking_event" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_event_booking_id" ON "foulad_booking_event" ("booking_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_event_deleted_at" ON "foulad_booking_event" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_booking_exception" ("id" text not null, "tenant_id" text not null, "owner_type" text check ("owner_type" in ('location', 'staff', 'resource')) not null, "owner_id" text not null, "kind" text check ("kind" in ('time_off', 'holiday', 'maintenance', 'extra_availability')) not null, "starts_at" timestamptz not null, "ends_at" timestamptz not null, "reason" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_booking_exception_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_exception_tenant_id" ON "foulad_booking_exception" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_exception_owner_id" ON "foulad_booking_exception" ("owner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_exception_deleted_at" ON "foulad_booking_exception" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_booking_location" ("id" text not null, "tenant_id" text not null, "name" text not null, "name_ar" text null, "address" jsonb null, "timezone" text not null default 'Asia/Bahrain', "phone" text null, "status" text check ("status" in ('active', 'inactive')) not null default 'active', "stock_location_id" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_booking_location_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_location_tenant_id" ON "foulad_booking_location" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_location_deleted_at" ON "foulad_booking_location" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_booking_resource" ("id" text not null, "tenant_id" text not null, "location_id" text not null, "name" text not null, "type" text not null, "capacity" integer not null default 1, "status" text check ("status" in ('active', 'maintenance', 'inactive')) not null default 'active', "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_booking_resource_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_resource_tenant_id" ON "foulad_booking_resource" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_resource_location_id" ON "foulad_booking_resource" ("location_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_resource_type" ON "foulad_booking_resource" ("type") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_resource_deleted_at" ON "foulad_booking_resource" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_booking_rule" ("id" text not null, "tenant_id" text not null, "owner_type" text check ("owner_type" in ('location', 'staff', 'resource')) not null, "owner_id" text not null, "location_id" text null, "weekday" integer not null, "start_time" text not null, "end_time" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_booking_rule_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_rule_tenant_id" ON "foulad_booking_rule" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_rule_owner_id" ON "foulad_booking_rule" ("owner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_rule_deleted_at" ON "foulad_booking_rule" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_booking_service" ("id" text not null, "tenant_id" text not null, "name" text not null, "name_ar" text null, "description" text null, "description_ar" text null, "category" text null, "images" jsonb null, "price" numeric not null, "currency_code" text not null default 'bhd', "tax_inclusive" boolean not null default true, "duration_min" integer not null, "prep_min" integer not null default 0, "cleanup_min" integer not null default 0, "buffer_min" integer not null default 0, "slot_interval_min" integer not null default 15, "min_notice_min" integer not null default 60, "max_advance_days" integer not null default 60, "capacity" integer not null default 1, "location_ids" jsonb not null, "staff_ids" jsonb null, "resource_requirements" jsonb null, "deposit" jsonb null, "cancellation_policy" jsonb null, "reschedule_policy" jsonb null, "online_bookable" boolean not null default true, "marketplace_visible" boolean not null default false, "requires_confirmation" boolean not null default false, "status" text check ("status" in ('active', 'inactive')) not null default 'active', "raw_price" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_booking_service_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_service_tenant_id" ON "foulad_booking_service" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_service_deleted_at" ON "foulad_booking_service" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_booking_staff" ("id" text not null, "tenant_id" text not null, "user_id" text null, "display_name" text not null, "title" text null, "bio" text null, "specialties" jsonb null, "location_ids" jsonb not null, "bookable" boolean not null default true, "status" text check ("status" in ('active', 'inactive')) not null default 'active', "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_booking_staff_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_staff_tenant_id" ON "foulad_booking_staff" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_staff_user_id" ON "foulad_booking_staff" ("user_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_booking_staff_deleted_at" ON "foulad_booking_staff" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_booking" cascade;`);

    this.addSql(`drop table if exists "foulad_booking_allocation" cascade;`);

    this.addSql(`drop table if exists "foulad_booking_event" cascade;`);

    this.addSql(`drop table if exists "foulad_booking_exception" cascade;`);

    this.addSql(`drop table if exists "foulad_booking_location" cascade;`);

    this.addSql(`drop table if exists "foulad_booking_resource" cascade;`);

    this.addSql(`drop table if exists "foulad_booking_rule" cascade;`);

    this.addSql(`drop table if exists "foulad_booking_service" cascade;`);

    this.addSql(`drop table if exists "foulad_booking_staff" cascade;`);
  }

}
