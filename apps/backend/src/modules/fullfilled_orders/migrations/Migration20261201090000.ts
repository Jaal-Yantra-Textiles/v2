import { Migration } from "@mikro-orm/migrations";

/**
 * Material on loan to a production run, and its return hop.
 *
 * HAND-WRITTEN, not `db:generate`d — same reasoning as Migration20261008090000.
 */
export class Migration20261201090000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "goods_transfer" add column if not exists "for_production_run_id" text null;`);
    this.addSql(`alter table if exists "goods_transfer" add column if not exists "return_to_origin" boolean not null default false;`);
    this.addSql(`alter table if exists "goods_transfer" add column if not exists "returns_transfer_id" text null;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_goods_transfer_for_production_run_id" ON "goods_transfer" ("for_production_run_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_goods_transfer_returns_transfer_id" ON "goods_transfer" ("returns_transfer_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_goods_transfer_returns_transfer_id";`);
    this.addSql(`drop index if exists "IDX_goods_transfer_for_production_run_id";`);
    this.addSql(`alter table if exists "goods_transfer" drop column if exists "returns_transfer_id";`);
    this.addSql(`alter table if exists "goods_transfer" drop column if exists "return_to_origin";`);
    this.addSql(`alter table if exists "goods_transfer" drop column if exists "for_production_run_id";`);
  }

}
