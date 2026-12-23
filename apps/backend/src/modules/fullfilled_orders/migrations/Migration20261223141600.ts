import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * A goods transfer that goes to a CUSTOMER names the order whose shipping
 * address it went to (`to_location_id` stays null on that leg).
 */
export class Migration20261223141600 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "goods_transfer" add column if not exists "to_order_id" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "goods_transfer" drop column if exists "to_order_id";`);
  }
}
