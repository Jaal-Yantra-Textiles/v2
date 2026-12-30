import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** What staff say about weaving a fabric: days (a range) and metres ready at its maker. */
export class Migration20261231230300 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "material_weaving" ("id" text not null, "raw_material_id" text not null, "days_min" integer null, "days_max" integer null, "ready_quantity" real null, "updated_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "material_weaving_pkey" primary key ("id"));`
    )
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_material_weaving_deleted_at" ON "material_weaving" ("deleted_at") WHERE deleted_at IS NULL;`)
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uniq_material_weaving_raw_material" ON "material_weaving" ("raw_material_id") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "material_weaving" cascade;`)
  }
}
