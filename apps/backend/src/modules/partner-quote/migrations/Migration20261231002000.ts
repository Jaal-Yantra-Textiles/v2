import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** #2984: JYT allows a shop to take buying requests before its partner can switch them on. */
export class Migration20261231002000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_store_setting" add column if not exists "is_allowed" boolean not null default false;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_store_setting" drop column if exists "is_allowed";`)
  }
}
