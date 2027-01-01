import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** The maker's own fabric on their job, as it was agreed. */
export class Migration20261231234200 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job" add column if not exists "own_fabric" jsonb null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job" drop column if exists "own_fabric";`)
  }
}
