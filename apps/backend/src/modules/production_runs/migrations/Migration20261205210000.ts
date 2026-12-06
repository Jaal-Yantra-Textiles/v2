import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2753 — what a completed run banked, item by item, so a maker's job that
 * fails its last quality check can write off exactly those units.
 * One nullable column; existing runs stay null (unrecorded, never guessed).
 */
export class Migration20261205210000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "production_runs" add column if not exists "stocked_lines" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "production_runs" drop column if exists "stocked_lines";`);
  }
}
