import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** #2608: "delivery is included in the price" on a brief. Off on every existing brief. */
export class Migration20261230220000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief" add column if not exists "delivery_included" boolean not null default false;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief" drop column if exists "delivery_included";`)
  }
}
