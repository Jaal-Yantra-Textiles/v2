import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2732 — producer partners buy materials from other partners.
 *
 * `buyer_partner_id`: the partner buying. Null = we are the buyer (every
 * existing row), so no backfill.
 * `supplier_partner_id`: the supplier the producer chose, before the order is
 * sent (the partner link is written only on send).
 *
 * Hand-written idempotent ALTER, like Migration20260930000000.
 */
export class Migration20261203000000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_orders" add column if not exists "buyer_partner_id" text null;`);
    this.addSql(`alter table if exists "inventory_orders" add column if not exists "supplier_partner_id" text null;`);
    this.addSql(`create index if not exists "IDX_inventory_orders_buyer_partner_id" on "inventory_orders" ("buyer_partner_id") where "deleted_at" is null and "buyer_partner_id" is not null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_inventory_orders_buyer_partner_id";`);
    this.addSql(`alter table if exists "inventory_orders" drop column if exists "supplier_partner_id";`);
    this.addSql(`alter table if exists "inventory_orders" drop column if exists "buyer_partner_id";`);
  }

}
