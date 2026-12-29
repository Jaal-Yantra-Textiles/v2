import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** Cash on delivery booked over the JYT link: what JYT collects for the seller, and when it was sent on. */
export class Migration20261229233500 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "link_shipment" add column if not exists "cod_amount" numeric null, add column if not exists "raw_cod_amount" jsonb null, add column if not exists "cod_paid_on_amount" numeric null, add column if not exists "raw_cod_paid_on_amount" jsonb null, add column if not exists "cod_commission_amount" numeric null, add column if not exists "raw_cod_commission_amount" jsonb null, add column if not exists "delivered_at" timestamptz null, add column if not exists "cod_paid_on_at" timestamptz null, add column if not exists "cod_payout_ref" text null, add column if not exists "cod_paid_on_by" text null, add column if not exists "cod_jyt_ref" text null, add column if not exists "cod_jyt_brought" boolean not null default false;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "link_shipment" drop column if exists "cod_amount", drop column if exists "raw_cod_amount", drop column if exists "cod_paid_on_amount", drop column if exists "raw_cod_paid_on_amount", drop column if exists "cod_commission_amount", drop column if exists "raw_cod_commission_amount", drop column if exists "delivered_at", drop column if exists "cod_paid_on_at", drop column if exists "cod_payout_ref", drop column if exists "cod_paid_on_by", drop column if exists "cod_jyt_ref", drop column if exists "cod_jyt_brought";`);
  }

}
