import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * A sample asked for after a full-order price is in: which price it stands in
 * front of, whether the request has gone out yet, and when a new price took
 * the earlier one's place. Additive: null on every existing row.
 */
export class Migration20261231213000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "design_inquiry" ` +
        `add column if not exists "sample_instead_of_response_id" text null, ` +
        `add column if not exists "waits_to_send_at" timestamptz null;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "idx_design_inquiry_sample_instead_of" ON "design_inquiry" ("sample_instead_of_response_id") WHERE sample_instead_of_response_id IS NOT NULL AND deleted_at IS NULL;`
    )
    this.addSql(`alter table if exists "design_inquiry_response" add column if not exists "replaced_at" timestamptz null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "design_inquiry_response" drop column if exists "replaced_at";`)
    this.addSql(`drop index if exists "idx_design_inquiry_sample_instead_of";`)
    this.addSql(
      `alter table if exists "design_inquiry" drop column if exists "sample_instead_of_response_id", drop column if exists "waits_to_send_at";`
    )
  }
}
