import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Where a finished run's goods should be SENT, set by staff: one of our stock
 * locations, or the customer of an order. Three nullable columns; every
 * existing run stays null (staff have not said).
 */
export class Migration20261223141500 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`
      alter table if exists "production_runs"
        add column if not exists "send_to_kind" text null,
        add column if not exists "send_to_location_id" text null,
        add column if not exists "send_to_order_id" text null;
    `);
    this.addSql(`
      alter table if exists "production_runs"
        drop constraint if exists "production_runs_send_to_kind_check";
    `);
    this.addSql(`
      alter table if exists "production_runs"
        add constraint "production_runs_send_to_kind_check"
        check("send_to_kind" in ('location', 'customer'));
    `);
  }

  override async down(): Promise<void> {
    this.addSql(`
      alter table if exists "production_runs"
        drop constraint if exists "production_runs_send_to_kind_check";
    `);
    this.addSql(`
      alter table if exists "production_runs"
        drop column if exists "send_to_kind",
        drop column if exists "send_to_location_id",
        drop column if exists "send_to_order_id";
    `);
  }
}
