import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** #2608: a quote can say delivery is inside its price, and keep our own courier estimate beside it. */
export class Migration20261231140000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote" add column if not exists "delivery_included" boolean not null default false, add column if not exists "courier_cost_estimate" numeric null, add column if not exists "raw_courier_cost_estimate" jsonb null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote" drop column if exists "delivery_included", drop column if exists "courier_cost_estimate", drop column if exists "raw_courier_cost_estimate";`)
  }
}
