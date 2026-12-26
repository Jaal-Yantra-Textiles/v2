import { Migration } from "@mikro-orm/migrations";

/**
 * #3062 — maker orders: a maker (or JYT staff for them) can decline, a parcel
 * can come back (`returned`), and staff settle what a return costs.
 */
export class Migration20261226180000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "link_maker_order" add column if not exists "declined_at" timestamptz null, add column if not exists "decline_reason" text null, add column if not exists "returned_at" timestamptz null, add column if not exists "return_kind" text check ("return_kind" in ('rto', 'buyer_return')) null, add column if not exists "return_reason" text null, add column if not exists "return_settled_at" timestamptz null, add column if not exists "return_charge" numeric null, add column if not exists "raw_return_charge" jsonb null, add column if not exists "maker_pay_refunded" boolean not null default false;`);
    this.addSql(`alter table if exists "link_maker_order" drop constraint if exists "link_maker_order_status_check";`);
    this.addSql(`alter table if exists "link_maker_order" add constraint "link_maker_order_status_check" check ("status" in ('awaiting_funds', 'released', 'accepted', 'label_booked', 'shipped', 'delivered', 'returned', 'canceled'));`);
  }

  override async down(): Promise<void> {
    this.addSql(`update "link_maker_order" set "status" = 'shipped' where "status" = 'returned';`);
    this.addSql(`alter table if exists "link_maker_order" drop constraint if exists "link_maker_order_status_check";`);
    this.addSql(`alter table if exists "link_maker_order" add constraint "link_maker_order_status_check" check ("status" in ('awaiting_funds', 'released', 'accepted', 'label_booked', 'shipped', 'delivered', 'canceled'));`);
    this.addSql(`alter table if exists "link_maker_order" drop column if exists "declined_at", drop column if exists "decline_reason", drop column if exists "returned_at", drop column if exists "return_kind", drop column if exists "return_reason", drop column if exists "return_settled_at", drop column if exists "return_charge", drop column if exists "raw_return_charge", drop column if exists "maker_pay_refunded";`);
  }

}
