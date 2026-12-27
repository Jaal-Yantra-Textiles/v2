import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * #3062 slice 3 — a producer's purchase can be delivered straight to a maker
 * working one of the producer's jobs. Two nullable columns; every existing
 * order keeps null (delivered to its buyer, as before).
 */
export class Migration20261228093000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_orders" add column if not exists "deliver_to_partner_id" text null;`)
    this.addSql(`alter table if exists "inventory_orders" add column if not exists "for_production_run_id" text null;`)
    this.addSql(
      `create index if not exists "IDX_inventory_orders_for_production_run_id" on "inventory_orders" ("for_production_run_id") where "for_production_run_id" is not null and "deleted_at" is null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_inventory_orders_for_production_run_id";`)
    this.addSql(`alter table if exists "inventory_orders" drop column if exists "for_production_run_id";`)
    this.addSql(`alter table if exists "inventory_orders" drop column if exists "deliver_to_partner_id";`)
  }
}
