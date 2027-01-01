import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * A partner's reply by email is saved ONCE on the order's timeline: the row
 * carries the email's Message-ID in `message_id`, and this index refuses a
 * second row for it. Only reply rows are covered; nothing else moves.
 */
export class Migration20270101153700 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uniq_inventory_order_activity_partner_reply" ON "inventory_order_activity" ("message_id") WHERE kind = 'partner_email_reply' AND message_id IS NOT NULL AND deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`DROP INDEX IF EXISTS "uniq_inventory_order_activity_partner_reply";`)
  }
}
