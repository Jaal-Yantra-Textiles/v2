import { Migration } from "@mikro-orm/migrations";

/** #3062 — a sale JYT brought to a dedicated store pays commission: the mark, and the commission kept at payout. */
export class Migration20261226220000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "link_payment" add column if not exists "jyt_brought" boolean not null default false, add column if not exists "seller_commission_amount" numeric null, add column if not exists "raw_seller_commission_amount" jsonb null;`);
    this.addSql(`alter table if exists "link_maker_order" add column if not exists "cod_jyt_brought" boolean not null default false, add column if not exists "cod_commission_amount" numeric null, add column if not exists "raw_cod_commission_amount" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "link_payment" drop column if exists "jyt_brought", drop column if exists "seller_commission_amount", drop column if exists "raw_seller_commission_amount";`);
    this.addSql(`alter table if exists "link_maker_order" drop column if exists "cod_jyt_brought", drop column if exists "cod_commission_amount", drop column if exists "raw_cod_commission_amount";`);
  }

}
