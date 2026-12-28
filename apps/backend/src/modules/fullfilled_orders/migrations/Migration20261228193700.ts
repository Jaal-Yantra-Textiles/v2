import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Founder 2026-12-28 (#3103): a dispatch records when its goods came off the
 * supplier's warehouse, and from which. The send has done that since #3132;
 * the `correct-supplier-stock-for-past-sends` job does it for sends before
 * then, and this column is how neither ever takes the same dispatch twice.
 */
export class Migration20261228193700 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_dispatch" add column if not exists "supplier_stock_taken_at" timestamptz null;`);
    this.addSql(`alter table if exists "inventory_dispatch" add column if not exists "supplier_stock_location_id" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_dispatch" drop column if exists "supplier_stock_location_id";`);
    this.addSql(`alter table if exists "inventory_dispatch" drop column if exists "supplier_stock_taken_at";`);
  }
}
