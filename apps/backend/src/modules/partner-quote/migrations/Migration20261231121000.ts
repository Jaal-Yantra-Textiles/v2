import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * #2984: an ask sent without the token of the one before it, and a refund that
 * was asked for but is not confirmed by the bank side yet.
 */
export class Migration20261231121000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_price_ask" add column if not exists "is_unproven" boolean not null default false;`)
    this.addSql(`alter table if exists "partner_quote_enquiry_deposit" add column if not exists "refund_requested_at" timestamptz null;`)
    this.addSql(`alter table if exists "partner_quote_enquiry_deposit" add column if not exists "refund_warned_at" timestamptz null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_enquiry_deposit" drop column if exists "refund_warned_at";`)
    this.addSql(`alter table if exists "partner_quote_enquiry_deposit" drop column if exists "refund_requested_at";`)
    this.addSql(`alter table if exists "partner_quote_price_ask" drop column if exists "is_unproven";`)
  }
}
