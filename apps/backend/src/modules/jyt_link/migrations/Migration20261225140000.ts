import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** #343 — courier bookings JYT makes for a partner's dedicated instance. Additive, re-runnable. */
export class Migration20261225140000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "link_shipment" ("id" text not null, "partner_id" text not null, "instance_audience" text not null, "reference_id" text not null, "carrier" text not null, "awb" text null, "lane" text null, "from_location_id" text not null, "weight_grams" integer null, "amount" numeric null, "raw_amount" jsonb null, "currency_code" text not null default 'inr', "tracking_url" text null, "label_url" text null, "provider_refs" jsonb null, "status" text check ("status" in ('booked', 'canceled')) not null default 'booked', "last_tracking_status" text null, "canceled_at" timestamptz null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "link_shipment_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_shipment_partner_id" ON "link_shipment" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_shipment_awb" ON "link_shipment" ("awb") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_shipment_deleted_at" ON "link_shipment" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "link_shipment" cascade;`);
  }

}
