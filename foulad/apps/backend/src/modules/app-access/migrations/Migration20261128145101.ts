import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261128145101 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "foulad_app_notification" ("id" text not null, "user_id" text not null, "tenant_id" text null, "type" text not null, "title" text not null, "body" text not null, "data" jsonb null, "push_status" text check ("push_status" in ('sent', 'no_device', 'not_configured', 'failed')) not null default 'no_device', "read_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_app_notification_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_notification_user_id" ON "foulad_app_notification" ("user_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_notification_tenant_id" ON "foulad_app_notification" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_notification_type" ON "foulad_app_notification" ("type") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_app_notification_deleted_at" ON "foulad_app_notification" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_app_notification" cascade;`);
  }

}
