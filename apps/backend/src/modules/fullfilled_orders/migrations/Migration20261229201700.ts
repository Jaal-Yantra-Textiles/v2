import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** India Post bookings partners start on JYT's wallet (founder, 2026-12-29). */
export class Migration20261229201700 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "courier_booking" (
      "id" text not null,
      "carrier" text not null default 'india_post',
      "booker" text not null,
      "inventory_shipment_id" text not null,
      "inventory_order_id" text null,
      "goods_transfer_id" text null,
      "production_run_id" text null,
      "partner_id" text null,
      "requested_by" text null,
      "status" text check ("status" in ('needs_approval', 'queued', 'booking', 'awaiting_confirmation', 'unclear', 'not_booked', 'confirmed', 'cancelled')) not null default 'queued',
      "pickup_date" text not null,
      "booking_day" text not null,
      "max_total_paise" integer not null,
      "quoted_paise" integer null,
      "price_paise" integer null,
      "cost_bearer" text check ("cost_bearer" in ('jyt', 'partner')) null,
      "cost_reason" text null,
      "job_id" text null,
      "article_number" text null,
      "booking_ref" text null,
      "charged_weight" text null,
      "error" text null,
      "started_at" timestamptz null,
      "finished_at" timestamptz null,
      "approved_by" text null,
      "confirmed_at" timestamptz null,
      "confirmed_by" text null,
      "cancelled_at" timestamptz null,
      "cancelled_by" text null,
      "created_at" timestamptz not null default now(),
      "updated_at" timestamptz not null default now(),
      "deleted_at" timestamptz null,
      constraint "courier_booking_pkey" primary key ("id")
    );`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_courier_booking_shipment_unique" ON "courier_booking" ("inventory_shipment_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_courier_booking_inventory_order_id" ON "courier_booking" ("inventory_order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_courier_booking_goods_transfer_id" ON "courier_booking" ("goods_transfer_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_courier_booking_partner_day" ON "courier_booking" ("partner_id", "booking_day") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_courier_booking_status" ON "courier_booking" ("status") WHERE deleted_at IS NULL;`);
    this.addSql(`create table if not exists "india_post_number" (
      "id" text not null,
      "number" text not null,
      "prefix" text not null,
      "serial" integer not null,
      "courier_booking_id" text not null,
      "created_at" timestamptz not null default now(),
      "updated_at" timestamptz not null default now(),
      "deleted_at" timestamptz null,
      constraint "india_post_number_pkey" primary key ("id")
    );`);
    // Not limited to live rows: a number is never given out twice, whatever happened to it.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_india_post_number_serial_unique" ON "india_post_number" ("prefix", "serial");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_india_post_number_courier_booking_id" ON "india_post_number" ("courier_booking_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_india_post_number_deleted_at" ON "india_post_number" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_courier_booking_deleted_at" ON "courier_booking" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "india_post_number" cascade;`);
    this.addSql(`drop table if exists "courier_booking" cascade;`);
  }
}
