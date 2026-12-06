import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** #2753 S2d — a producer accepts a maker's estimate. Additive, nullable. */
export class Migration20261204190000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "design_inquiry_response" add column if not exists "accepted_at" timestamptz null;`)
    this.addSql(`alter table if exists "design_inquiry_response" add column if not exists "production_run_id" text null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "design_inquiry_response" drop column if exists "accepted_at", drop column if exists "production_run_id";`)
  }
}
