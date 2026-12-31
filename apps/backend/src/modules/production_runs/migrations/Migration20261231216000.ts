import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** The part of an agreed total paid once, however many pieces are made. */
export class Migration20261231216000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "production_runs" add column if not exists "fixed_pay" real null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "production_runs" drop column if exists "fixed_pay";`);
  }
}
