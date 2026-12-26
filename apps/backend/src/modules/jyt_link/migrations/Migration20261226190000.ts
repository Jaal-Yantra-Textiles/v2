import { Migration } from "@mikro-orm/migrations";

/** #3062 — a buyer payment JYT collected for a dedicated instance: what was paid on to the seller, and when. */
export class Migration20261226190000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "link_payment" add column if not exists "seller_paid_amount" numeric null, add column if not exists "raw_seller_paid_amount" jsonb null, add column if not exists "seller_fee_amount" numeric null, add column if not exists "raw_seller_fee_amount" jsonb null, add column if not exists "seller_paid_at" timestamptz null, add column if not exists "seller_payout_ref" text null, add column if not exists "seller_paid_by" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "link_payment" drop column if exists "seller_paid_amount", drop column if exists "raw_seller_paid_amount", drop column if exists "seller_fee_amount", drop column if exists "raw_seller_fee_amount", drop column if exists "seller_paid_at", drop column if exists "seller_payout_ref", drop column if exists "seller_paid_by";`);
  }

}
