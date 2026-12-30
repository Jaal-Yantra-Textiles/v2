import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * A sample before the full order: what a request is for, the maker's price for
 * the full order, the producer's decision on the sample; and taking a request
 * back. Additive: every existing request reads as a full order, sent by the
 * partner, not cancelled.
 */
export class Migration20261231190000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "design_inquiry" ` +
        `add column if not exists "purpose" text check ("purpose" in ('production', 'sample')) not null default 'production', ` +
        `add column if not exists "full_quantity" integer null, ` +
        `add column if not exists "sample_of_inquiry_id" text null, ` +
        `add column if not exists "sent_by" text check ("sent_by" in ('partner', 'staff')) not null default 'partner', ` +
        `add column if not exists "sent_by_user_id" text null, ` +
        `add column if not exists "cancelled_at" timestamptz null, ` +
        `add column if not exists "cancelled_by" text null, ` +
        `add column if not exists "cancel_reason" text null;`
    )
    this.addSql(`alter table if exists "design_inquiry_response" add column if not exists "full_prefill" jsonb null;`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uniq_design_inquiry_sample_of" ON "design_inquiry" ("sample_of_inquiry_id") WHERE sample_of_inquiry_id IS NOT NULL AND deleted_at IS NULL;`
    )

    this.addSql(
      `create table if not exists "design_inquiry_price" ("id" text not null, "response_id" text not null, "quantity" integer not null, "unit" text not null default 'piece', "unit_price" numeric not null, "setup_fee" numeric not null default 0, "total" numeric not null, "currency_code" text not null default 'inr', "lead_time_days" integer null, "firm_until" timestamptz null, "rate_id" text null, "raw_unit_price" jsonb not null, "raw_setup_fee" jsonb not null default '{"value":"0","precision":20}', "raw_total" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "design_inquiry_price_pkey" primary key ("id"));`
    )
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_design_inquiry_price_deleted_at" ON "design_inquiry_price" ("deleted_at") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "uniq_design_inquiry_price_response" ON "design_inquiry_price" ("response_id") WHERE deleted_at IS NULL;`)

    this.addSql(
      `create table if not exists "design_sample_decision" ("id" text not null, "inquiry_id" text not null, "round" integer not null default 1, "decision" text check ("decision" in ('approve', 'stop')) not null, "notes" text null, "decided_by_partner_id" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "design_sample_decision_pkey" primary key ("id"));`
    )
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_design_sample_decision_deleted_at" ON "design_sample_decision" ("deleted_at") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "uniq_design_sample_decision_round" ON "design_sample_decision" ("inquiry_id", "round") WHERE deleted_at IS NULL;`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "design_sample_decision" cascade;`)
    this.addSql(`drop table if exists "design_inquiry_price" cascade;`)
    this.addSql(`alter table if exists "design_inquiry_response" drop column if exists "full_prefill";`)
    this.addSql(`drop index if exists "uniq_design_inquiry_sample_of";`)
    this.addSql(
      `alter table if exists "design_inquiry" drop column if exists "purpose", drop column if exists "full_quantity", ` +
        `drop column if exists "sample_of_inquiry_id", drop column if exists "sent_by", drop column if exists "sent_by_user_id", ` +
        `drop column if exists "cancelled_at", drop column if exists "cancelled_by", drop column if exists "cancel_reason";`
    )
  }
}
