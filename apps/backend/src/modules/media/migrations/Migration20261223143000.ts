import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Album review for FABRIC: a link says what its photos show (`kind`), and an
 * answer can carry fibre, width, metres available and the ₹ price per metre.
 * Additive only: existing links become `piece`, existing answers keep nulls.
 */
export class Migration20261223143000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "album_review_link" add column if not exists "kind" text check ("kind" in ('piece', 'fabric')) not null default 'piece';`)
    this.addSql(`alter table if exists "album_review_answer" add column if not exists "fibre" text null, add column if not exists "width" real null, add column if not exists "width_unit" text check ("width_unit" in ('cm', 'inch')) null, add column if not exists "metres_available" real null, add column if not exists "price_per_metre" integer null, add column if not exists "min_length_m" real null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "album_review_answer" drop column if exists "fibre", drop column if exists "width", drop column if exists "width_unit", drop column if exists "metres_available", drop column if exists "price_per_metre", drop column if exists "min_length_m";`)
    this.addSql(`alter table if exists "album_review_link" drop column if exists "kind";`)
  }
}
