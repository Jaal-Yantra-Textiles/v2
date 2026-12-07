import { Migration } from "@mikro-orm/migrations";

/**
 * How much stock each applied consumption log actually took off — what a
 * material loan's leftover is computed from.
 */
export class Migration20261201090500 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "consumption_log" add column if not exists "inventory_applied_quantity" real null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "consumption_log" drop column if exists "inventory_applied_quantity";`);
  }

}
