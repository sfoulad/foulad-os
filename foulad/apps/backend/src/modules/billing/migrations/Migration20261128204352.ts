import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261128204352 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_billing_account" add column if not exists "activated_at" timestamptz null, add column if not exists "cancelled_at" timestamptz null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "foulad_billing_account" drop column if exists "activated_at", drop column if exists "cancelled_at";`);
  }

}
