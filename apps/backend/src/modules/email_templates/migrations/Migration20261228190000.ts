import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * A shared partner's own wording for their buyer emails. `partner_id` null is
 * JYT's own row (every existing row), so nothing that sends today changes.
 */
export class Migration20261228190000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "email_template" add column if not exists "partner_id" text null;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_email_template_partner_key" ON "email_template" ("partner_id", "template_key", "locale") WHERE deleted_at IS NULL AND partner_id IS NOT NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_email_template_partner_key";`);
    this.addSql(`alter table if exists "email_template" drop column if exists "partner_id";`);
  }

}
