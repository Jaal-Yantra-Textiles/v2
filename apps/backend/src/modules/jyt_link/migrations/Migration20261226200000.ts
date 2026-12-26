import { Migration } from "@mikro-orm/migrations";

/** #3062 — cash on delivery on a maker order: what the parcel collects, and when that cash was paid on to the seller. */
export class Migration20261226200000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "link_maker_order" add column if not exists "cod_amount" numeric null, add column if not exists "raw_cod_amount" jsonb null, add column if not exists "cod_paid_on_amount" numeric null, add column if not exists "raw_cod_paid_on_amount" jsonb null, add column if not exists "cod_paid_on_at" timestamptz null, add column if not exists "cod_payout_ref" text null, add column if not exists "cod_paid_on_by" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "link_maker_order" drop column if exists "cod_amount", drop column if exists "raw_cod_amount", drop column if exists "cod_paid_on_amount", drop column if exists "raw_cod_paid_on_amount", drop column if exists "cod_paid_on_at", drop column if exists "cod_payout_ref", drop column if exists "cod_paid_on_by";`);
  }

}
