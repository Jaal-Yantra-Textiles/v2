import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261220120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "carrier_rate_card" ("id" text not null, "carrier" text not null, "service" text not null, "name" text not null, "lane" text check ("lane" in ('b2c', 'b2b')) not null default 'b2c', "currency" text not null default 'inr', "volumetric_divisor" integer not null, "fuel_surcharge_percent" real not null default 0, "zones" jsonb not null, "risk_surcharge" jsonb null, "valid_from" timestamptz not null, "valid_to" timestamptz null, "is_active" boolean not null default true, "source" text null, "notes" text null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "carrier_rate_card_pkey" primary key ("id"));`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_carrier_rate_card_deleted_at" ON "carrier_rate_card" ("deleted_at") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_carrier_rate_card_carrier_service" ON "carrier_rate_card" ("carrier", "service") WHERE deleted_at IS NULL;`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "carrier_rate_card" cascade;`)
  }
}
