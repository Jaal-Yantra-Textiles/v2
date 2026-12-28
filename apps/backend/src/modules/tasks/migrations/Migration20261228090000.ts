import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** Partner-owned task templates (NULL owner = JYT's own), and who completes a task: the partner or JYT staff. */
export class Migration20261228090000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "task_template" add column if not exists "owner_partner_id" text null;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_task_template_owner_partner_id" ON "task_template" ("owner_partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`alter table if exists "task_template" add column if not exists "done_by" text check ("done_by" in ('partner', 'jyt')) not null default 'partner';`);
    this.addSql(`alter table if exists "task" add column if not exists "done_by" text check ("done_by" in ('partner', 'jyt')) not null default 'partner';`);
    // Prod's "JYT Quality Check" (founder 2026-12-28) is done by JYT staff. No-op elsewhere.
    this.addSql(`update "task_template" set "done_by" = 'jyt' where "id" = '01MAXYWRANYZHBQ55AK9RKC41K';`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "task" drop column if exists "done_by";`);
    this.addSql(`alter table if exists "task_template" drop column if exists "done_by";`);
    this.addSql(`drop index if exists "IDX_task_template_owner_partner_id";`);
    this.addSql(`alter table if exists "task_template" drop column if exists "owner_partner_id";`);
  }

}
