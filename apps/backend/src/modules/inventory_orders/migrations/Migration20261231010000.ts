import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Whether a JYT fabric line's total was added to the design's metres per piece.
 * No default and no backfill on purpose: NULL means "attached by the old code,
 * which added it" (see src/lib/jyt-material-metres.ts).
 */
export class Migration20261231010000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_material" add column if not exists "planned_total_added" boolean null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_material" drop column if exists "planned_total_added";`);
  }
}
