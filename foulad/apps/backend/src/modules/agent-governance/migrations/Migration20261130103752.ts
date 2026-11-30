import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261130103752 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_audit_log_created_at" ON "foulad_audit_log" ("created_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_foulad_audit_log_created_at";`);
  }

}
