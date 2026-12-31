import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** A price for whole packs of a handwoven material. Empty = no pack price. */
export class Migration20261231210000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "raw_materials" add column if not exists "pack_size" real null, add column if not exists "pack_discount_percent" real null, add column if not exists "pack_discount_from_supplier" boolean null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "raw_materials" drop column if exists "pack_size", drop column if exists "pack_discount_percent", drop column if exists "pack_discount_from_supplier";`);
  }
}
