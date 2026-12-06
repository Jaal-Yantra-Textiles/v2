import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * #2753 S2c — producer → maker estimate requests on design_inquiry.
 *
 * Additive and nullable/defaulted, so existing admin inquiries read the same:
 * every old row becomes kind 'questions'.
 */
export class Migration20261204160000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "design_inquiry" add column if not exists "kind" text check ("kind" in ('questions', 'estimate')) not null default 'questions';`)
    this.addSql(`alter table if exists "design_inquiry" add column if not exists "requested_by_partner_id" text null;`)
    this.addSql(`alter table if exists "design_inquiry" add column if not exists "facets" jsonb null;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "idx_design_inquiry_requested_by" ON "design_inquiry" ("requested_by_partner_id") WHERE deleted_at IS NULL;`)

    this.addSql(`alter table if exists "design_inquiry_response" add column if not exists "quantity" integer null;`)
    this.addSql(`alter table if exists "design_inquiry_response" add column if not exists "unit" text null;`)
    this.addSql(`alter table if exists "design_inquiry_response" add column if not exists "unit_price" numeric null;`)
    this.addSql(`alter table if exists "design_inquiry_response" add column if not exists "raw_unit_price" jsonb null;`)
    this.addSql(`alter table if exists "design_inquiry_response" add column if not exists "setup_fee" numeric null;`)
    this.addSql(`alter table if exists "design_inquiry_response" add column if not exists "raw_setup_fee" jsonb null;`)
    this.addSql(`alter table if exists "design_inquiry_response" add column if not exists "firm_until" timestamptz null;`)
    this.addSql(`alter table if exists "design_inquiry_response" add column if not exists "prefill" jsonb null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "idx_design_inquiry_requested_by";`)
    this.addSql(`alter table if exists "design_inquiry" drop column if exists "kind", drop column if exists "requested_by_partner_id", drop column if exists "facets";`)
    this.addSql(`alter table if exists "design_inquiry_response" drop column if exists "quantity", drop column if exists "unit", drop column if exists "unit_price", drop column if exists "raw_unit_price", drop column if exists "setup_fee", drop column if exists "raw_setup_fee", drop column if exists "firm_until", drop column if exists "prefill";`)
  }
}
