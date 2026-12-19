import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Approval per piece (2026-12-20): a request can be for one order line (its
 * design and runs) instead of the whole order. All nullable — old rows stay
 * whole-order requests.
 */
export class Migration20261220061500 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "order_approval" add column if not exists "order_line_item_id" text null, add column if not exists "production_run_id" text null, add column if not exists "design_id" text null, add column if not exists "item_title" text null;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_order_approval_order_line_item_id" ON "order_approval" ("order_line_item_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`DROP INDEX IF EXISTS "IDX_order_approval_order_line_item_id";`);
    this.addSql(`alter table if exists "order_approval" drop column if exists "order_line_item_id", drop column if exists "production_run_id", drop column if exists "design_id", drop column if exists "item_title";`);
  }

}
