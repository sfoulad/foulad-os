import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261128172909 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_billing_invoice" drop constraint if exists "foulad_billing_invoice_tenant_id_period_unique";`);
    this.addSql(`alter table if exists "foulad_billing_invoice" drop constraint if exists "foulad_billing_invoice_number_unique";`);
    this.addSql(`alter table if exists "foulad_billing_account" drop constraint if exists "foulad_billing_account_tenant_id_unique";`);
    this.addSql(`create table if not exists "foulad_billing_account" ("id" text not null, "tenant_id" text not null, "plan_code" text not null, "cycle" text check ("cycle" in ('monthly', 'yearly')) not null default 'monthly', "currency_code" text not null default 'bhd', "status" text check ("status" in ('trialing', 'active', 'past_due', 'suspended', 'cancelled', 'complimentary')) not null default 'complimentary', "mode" text check ("mode" in ('sandbox', 'live')) not null default 'sandbox', "billing_email" text null, "trial_ends_at" timestamptz null, "current_period_start" timestamptz null, "current_period_end" timestamptz null, "note" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_billing_account_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_billing_account_tenant_id_unique" ON "foulad_billing_account" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_billing_account_deleted_at" ON "foulad_billing_account" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_billing_invoice" ("id" text not null, "tenant_id" text not null, "account_id" text not null, "number" text not null, "period" text not null, "status" text check ("status" in ('draft', 'open', 'paid', 'void')) not null default 'draft', "mode" text check ("mode" in ('sandbox', 'live')) not null default 'sandbox', "currency_code" text not null, "lines" jsonb not null, "subtotal" text not null, "tax" text not null, "total" text not null, "issued_at" timestamptz null, "due_at" timestamptz null, "paid_at" timestamptz null, "payment_method" text null, "payment_reference" text null, "voided_at" timestamptz null, "created_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_billing_invoice_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_billing_invoice_tenant_id" ON "foulad_billing_invoice" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_billing_invoice_number_unique" ON "foulad_billing_invoice" ("number") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_billing_invoice_deleted_at" ON "foulad_billing_invoice" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_billing_invoice_tenant_id_period_unique" ON "foulad_billing_invoice" ("tenant_id", "period") WHERE deleted_at IS NULL AND status <> 'void';`);

    this.addSql(`create table if not exists "foulad_billing_ledger" ("id" text not null, "tenant_id" text not null, "invoice_id" text null, "kind" text check ("kind" in ('invoice_paid', 'credit', 'refund', 'adjustment')) not null, "mode" text check ("mode" in ('sandbox', 'live')) not null, "currency_code" text not null, "amount" text not null, "reference" text null, "actor" text null, "occurred_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_billing_ledger_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_billing_ledger_tenant_id" ON "foulad_billing_ledger" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_billing_ledger_deleted_at" ON "foulad_billing_ledger" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_billing_account" cascade;`);

    this.addSql(`drop table if exists "foulad_billing_invoice" cascade;`);

    this.addSql(`drop table if exists "foulad_billing_ledger" cascade;`);
  }

}
