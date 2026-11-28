import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261128201025 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_vendor_order" add column if not exists "commission_rate" integer null, add column if not exists "commission_basis" text null, add column if not exists "commission_recipient" text null, add column if not exists "settlement_status" text null, add column if not exists "settled_at" timestamptz null, add column if not exists "settlement_reference" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "foulad_vendor_order" drop column if exists "commission_rate", drop column if exists "commission_basis", drop column if exists "commission_recipient", drop column if exists "settlement_status", drop column if exists "settled_at", drop column if exists "settlement_reference";`);
  }

}
