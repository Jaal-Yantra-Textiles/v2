import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** The steps a producer picked for a maker's job (task template ids). */
export class Migration20261228170000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job" add column if not exists "task_template_ids" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job" drop column if exists "task_template_ids";`);
  }

}
