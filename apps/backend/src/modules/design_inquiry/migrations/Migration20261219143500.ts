import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * #2935 — a producer's estimate request can come AFTER another one on the same
 * design (stitching, then embroidery). Additive, nullable.
 */
export class Migration20261219143500 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "design_inquiry" add column if not exists "after_inquiry_id" text null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "design_inquiry" drop column if exists "after_inquiry_id";`)
  }
}
