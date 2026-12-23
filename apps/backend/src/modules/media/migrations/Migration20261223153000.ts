import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Album review prefill (#2909): staff can fill an answer in for the partner to
 * check. `prefilled_at` is set by staff and cleared when the partner saves the
 * card; while set the card is not answered. Additive only: existing answers
 * keep null, which is "the partner's own answer".
 */
export class Migration20261223153000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "album_review_answer" add column if not exists "prefilled_at" timestamptz null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "album_review_answer" drop column if exists "prefilled_at";`)
  }
}
