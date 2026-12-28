import { Migration } from "@mikro-orm/migrations";

/** #3062 — a delivered stock order taken in by the seller's server: when, whether it was added to stock, and why not. Additive, re-runnable. */
export class Migration20261227110000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "link_maker_order" add column if not exists "stock_received_at" timestamptz null, add column if not exists "stock_added" boolean null, add column if not exists "stock_note" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "link_maker_order" drop column if exists "stock_received_at", drop column if exists "stock_added", drop column if exists "stock_note";`);
  }

}
