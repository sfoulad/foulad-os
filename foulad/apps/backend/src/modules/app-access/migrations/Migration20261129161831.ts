import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261129161831 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_app_identity" drop constraint if exists "foulad_app_identity_provider_check";`);

    this.addSql(`alter table if exists "foulad_app_identity" add constraint "foulad_app_identity_provider_check" check("provider" in ('apple', 'google', 'dev', 'phone', 'email'));`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "foulad_app_identity" drop constraint if exists "foulad_app_identity_provider_check";`);

    this.addSql(`alter table if exists "foulad_app_identity" add constraint "foulad_app_identity_provider_check" check("provider" in ('apple', 'google', 'dev'));`);
  }

}
