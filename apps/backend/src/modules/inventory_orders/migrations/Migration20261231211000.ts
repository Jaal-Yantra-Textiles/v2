import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** The pack terms a JYT material line was sold at. Existing lines keep their price and stay empty. */
export class Migration20261231211000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_material" add column if not exists "list_unit_cost" numeric null, add column if not exists "raw_list_unit_cost" jsonb null, add column if not exists "pack_size" real null, add column if not exists "pack_discount_percent" real null, add column if not exists "pack_discount_from_supplier" boolean null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_material" drop column if exists "list_unit_cost", drop column if exists "raw_list_unit_cost", drop column if exists "pack_size", drop column if exists "pack_discount_percent", drop column if exists "pack_discount_from_supplier";`);
  }
}
