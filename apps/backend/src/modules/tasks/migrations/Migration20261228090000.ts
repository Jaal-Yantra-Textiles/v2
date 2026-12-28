import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** Partner-owned task templates: NULL owner = JYT's own (global). */
export class Migration20261228090000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "task_template" add column if not exists "owner_partner_id" text null;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_task_template_owner_partner_id" ON "task_template" ("owner_partner_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_task_template_owner_partner_id";`);
    this.addSql(`alter table if exists "task_template" drop column if exists "owner_partner_id";`);
  }

}
