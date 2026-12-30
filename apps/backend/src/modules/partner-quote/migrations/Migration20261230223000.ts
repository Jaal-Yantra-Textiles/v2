import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** #2608: staff can take a whole style off a live brief. Every existing style stays shown. */
export class Migration20261230223000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief_option" add column if not exists "hidden" boolean not null default false;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief_option" drop column if exists "hidden";`)
  }
}
