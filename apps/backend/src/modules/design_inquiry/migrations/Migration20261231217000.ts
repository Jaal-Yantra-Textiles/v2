import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** A sample's fabrics as a choice: the one picked, and a maker's own price for one of them. Rows already there have no choice. */
export class Migration20261231217000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "design_inquiry" add column if not exists "pick_one_fabric" boolean not null default false, add column if not exists "picked_fabric_id" text null, add column if not exists "picked_fabric_at" timestamptz null, add column if not exists "picked_fabric_in_stock" boolean null;`);
    this.addSql(`alter table if exists "design_inquiry_response" add column if not exists "fabric_prices" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "design_inquiry" drop column if exists "pick_one_fabric", drop column if exists "picked_fabric_id", drop column if exists "picked_fabric_at", drop column if exists "picked_fabric_in_stock";`);
    this.addSql(`alter table if exists "design_inquiry_response" drop column if exists "fabric_prices";`);
  }
}
