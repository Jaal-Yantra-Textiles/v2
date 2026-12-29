import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Founder 2026-12-29 — one price for the finished design: a maker's job and
 * its fabric on ONE bill. The amount due first is frozen on the bill, and what
 * was moved remembers where it came from. Additive only.
 */
export class Migration20261229235800 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill" add column if not exists "first_payment_amount" integer null, add column if not exists "merged_into_bill_id" text null;`);
    this.addSql(`alter table if exists "inventory_purchase_bill_material" add column if not exists "origin_bill_id" text null;`);
    this.addSql(`alter table if exists "inventory_orders" add column if not exists "origin_bill_id" text null, add column if not exists "origin_location_id" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_orders" drop column if exists "origin_bill_id", drop column if exists "origin_location_id";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_material" drop column if exists "origin_bill_id";`);
    this.addSql(`alter table if exists "inventory_purchase_bill" drop column if exists "first_payment_amount", drop column if exists "merged_into_bill_id";`);
  }
}
