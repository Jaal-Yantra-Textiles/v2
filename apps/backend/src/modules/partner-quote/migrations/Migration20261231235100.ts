import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** #2608: a brief whose quote may send itself, and what the maker charges us beside each price. */
export class Migration20261231235100 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief" add column if not exists "destination_postal_code" text null, add column if not exists "destination_city" text null, add column if not exists "auto_quote" boolean not null default false, add column if not exists "auto_quote_with_notes" boolean not null default false, add column if not exists "auto_quote_max_total" numeric null, add column if not exists "raw_auto_quote_max_total" jsonb null, add column if not exists "seen_price_version" text null, add column if not exists "auto_quote_result" jsonb null;`)
    this.addSql(`alter table if exists "partner_quote_brief_part" add column if not exists "unit_weight_grams" integer null, add column if not exists "hs_code" text null, add column if not exists "handmade_shawl" boolean not null default false;`)
    this.addSql(`alter table if exists "partner_quote_brief_choice" add column if not exists "cost_rate_id" text null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief_choice" drop column if exists "cost_rate_id";`)
    this.addSql(`alter table if exists "partner_quote_brief_part" drop column if exists "unit_weight_grams", drop column if exists "hs_code", drop column if exists "handmade_shawl";`)
    this.addSql(`alter table if exists "partner_quote_brief" drop column if exists "destination_postal_code", drop column if exists "destination_city", drop column if exists "auto_quote", drop column if exists "auto_quote_with_notes", drop column if exists "auto_quote_max_total", drop column if exists "raw_auto_quote_max_total", drop column if exists "seen_price_version", drop column if exists "auto_quote_result";`)
  }
}
