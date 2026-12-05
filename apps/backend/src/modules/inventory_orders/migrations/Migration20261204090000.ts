import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2732 S1c — goods that fail our quality check with "replace" go back to the
 * weaver, so they leave the producer's warehouse. The check row records what
 * it took out (`stock_moves`) so a changed decision restores exactly that.
 *
 * Nullable, no default: every existing check moved no stock, which is true.
 * Hand-written idempotent DDL, like the module's other migrations.
 */
export class Migration20261204090000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_order_quality_check" add column if not exists "stock_moves" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_order_quality_check" drop column if exists "stock_moves";`);
  }
}
