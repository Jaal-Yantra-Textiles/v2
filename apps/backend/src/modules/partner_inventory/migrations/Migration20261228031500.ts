import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261228031500 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "partner_inventory_adjustment" ("id" text not null, "partner_id" text not null, "inventory_item_id" text not null, "location_id" text not null, "delta" numeric not null, "raw_delta" jsonb not null, "stocked_before" numeric null, "raw_stocked_before" jsonb null, "stocked_after" numeric null, "raw_stocked_after" jsonb null, "reason" text check ("reason" in ('count', 'damaged', 'lost', 'found', 'returned', 'received', 'used', 'other')) not null, "note" text null, "created_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "partner_inventory_adjustment_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_inventory_adjustment_deleted_at" ON "partner_inventory_adjustment" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_inventory_adjustment_partner_id_created_at" ON "partner_inventory_adjustment" ("partner_id", "created_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_inventory_adjustment_inventory_item_id_location_id" ON "partner_inventory_adjustment" ("inventory_item_id", "location_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "partner_inventory_adjustment" cascade;`);
  }

}
