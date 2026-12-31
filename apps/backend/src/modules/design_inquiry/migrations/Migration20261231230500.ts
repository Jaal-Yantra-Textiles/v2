import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** The packed parcel a maker states with their price, for the courier estimate. */
export class Migration20261231230500 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "design_inquiry_response" add column if not exists "parcel" jsonb null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "design_inquiry_response" drop column if exists "parcel";`)
  }
}
