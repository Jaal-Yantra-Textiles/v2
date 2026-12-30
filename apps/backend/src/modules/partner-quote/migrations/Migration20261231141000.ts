import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * #2608: a quote made from a brief. The brief keeps its deposit terms, the
 * quote knows its brief, and a draft line can be a piece that is made to order.
 */
export class Migration20261231141000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief" add column if not exists "deposit_pct" integer null, add column if not exists "balance_trigger" text check ("balance_trigger" in ('dispatch', 'sample_approved', 'manual')) null;`)
    this.addSql(`alter table if exists "partner_quote" add column if not exists "brief_id" text null, add column if not exists "brief_fingerprint" text null, add column if not exists "agreed_gst_rate" real null, add column if not exists "made_from_draft_id" text null;`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_partner_quote_made_from_draft" ON "partner_quote" ("made_from_draft_id") WHERE made_from_draft_id IS NOT NULL AND deleted_at IS NULL;`)
    // Two staff pressing the button together get one draft.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_partner_quote_one_draft_per_brief" ON "partner_quote" ("brief_id") WHERE status = 'draft' AND deleted_at IS NULL;`)
    this.addSql(`alter table if exists "partner_quote_line" alter column "variant_id" drop not null;`)
    this.addSql(`alter table if exists "partner_quote_line" add column if not exists "title" text null, add column if not exists "size" text null, add column if not exists "agreed_unit_amount" numeric null, add column if not exists "raw_agreed_unit_amount" jsonb null, add column if not exists "charged_once" boolean not null default false, add column if not exists "hs_code" text null, add column if not exists "handmade_shawl" boolean not null default false;`)
  }

  override async down(): Promise<void> {
    // "variant_id" stays nullable: a draft may hold lines without one.
    this.addSql(`alter table if exists "partner_quote_line" drop column if exists "title", drop column if exists "size", drop column if exists "agreed_unit_amount", drop column if exists "raw_agreed_unit_amount", drop column if exists "charged_once", drop column if exists "hs_code", drop column if exists "handmade_shawl";`)
    this.addSql(`drop index if exists "IDX_partner_quote_one_draft_per_brief";`)
    this.addSql(`drop index if exists "IDX_partner_quote_made_from_draft";`)
    this.addSql(`alter table if exists "partner_quote" drop column if exists "brief_id", drop column if exists "brief_fingerprint", drop column if exists "agreed_gst_rate", drop column if exists "made_from_draft_id";`)
    this.addSql(`alter table if exists "partner_quote_brief" drop column if exists "deposit_pct", drop column if exists "balance_trigger";`)
  }
}
