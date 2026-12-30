import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** A producer's question to JYT about fabric that is not on its shelf. New table only. */
export class Migration20261231200000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "inventory_material_ask" ("id" text not null, "partner_id" text not null, "design_id" text null, "inventory_item_id" text null, "fabric" text not null, "quantity" numeric not null, "unit" text not null default 'Meter', "needed_by" timestamptz null, "note" text null, "status" text check ("status" in ('open', 'answered', 'closed')) not null default 'open', "answer" text null, "answered_at" timestamptz null, "answered_by" text null, "closed_at" timestamptz null, "closed_by" text check ("closed_by" in ('partner', 'staff')) null, "raw_quantity" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "inventory_material_ask_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_material_ask_deleted_at" ON "inventory_material_ask" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_material_ask_partner" ON "inventory_material_ask" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_material_ask_status" ON "inventory_material_ask" ("status") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "inventory_material_ask" cascade;`);
  }

}
