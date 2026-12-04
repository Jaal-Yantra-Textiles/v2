import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** #2732: process / workshop photos on the artisan product detail. */
export class Migration20261204120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "artisan_product_detail" add column if not exists "production_photos" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "artisan_product_detail" drop column if exists "production_photos";`);
  }
}
