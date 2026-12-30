import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** A maker's own courier, and the carrier's delivered / expected dates. */
export class Migration20261231230100 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "inventory_shipment" add column if not exists "own_courier" boolean null, add column if not exists "delivered_at" timestamptz null, add column if not exists "expected_delivery_at" timestamptz null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table if exists "inventory_shipment" drop column if exists "own_courier", drop column if exists "delivered_at", drop column if exists "expected_delivery_at";`
    )
  }
}
