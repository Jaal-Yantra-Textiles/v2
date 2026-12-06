import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2753 — the stock a maker job's final failed check wrote off:
 * `{ removed: [{ inventory_item_id, location_id, quantity }], unrecorded }`,
 * so a changed decision can put back exactly that. One nullable column.
 */
export class Migration20261205211000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job_check" add column if not exists "stock_moves" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job_check" drop column if exists "stock_moves";`);
  }
}
