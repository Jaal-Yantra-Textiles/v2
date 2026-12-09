import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2732 — a buyer's damage / mismatch report within 7 days of delivery.
 */
export class Migration20261209143000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "delivery_claim" ("id" text not null, "order_id" text not null, "kind" text check ("kind" in ('transit_damage', 'not_as_approved')) not null, "description" text not null, "photos" jsonb null, "contact_email" text null, "status" text check ("status" in ('open', 'accepted', 'declined')) not null default 'open', "delivered_at" timestamptz null, "resolution_note" text null, "resolved_at" timestamptz null, "resolved_by" text null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "delivery_claim_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_delivery_claim_order_id" ON "delivery_claim" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_delivery_claim_deleted_at" ON "delivery_claim" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "delivery_claim" cascade;`);
  }

}
