import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** How a sample is priced, kept on the request; the pattern cost on the maker's answer. Rows already there keep null: priced as before. */
export class Migration20261231214000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "design_inquiry" add column if not exists "sample_maker_bps" integer null, add column if not exists "sample_jyt_bps" integer null, add column if not exists "sample_pattern_fee" integer null;`);
    this.addSql(`alter table if exists "design_inquiry_response" add column if not exists "pattern_fee" integer null, add column if not exists "pattern_fee_given_at" timestamptz null, add column if not exists "pattern_fee_set_by" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "design_inquiry" drop column if exists "sample_maker_bps", drop column if exists "sample_jyt_bps", drop column if exists "sample_pattern_fee";`);
    this.addSql(`alter table if exists "design_inquiry_response" drop column if exists "pattern_fee", drop column if exists "pattern_fee_given_at", drop column if exists "pattern_fee_set_by";`);
  }
}
