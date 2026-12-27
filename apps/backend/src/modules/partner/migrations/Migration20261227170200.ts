import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #3095 — how much of each run payout is held until quality is known, per
 * maker, in basis points. NULL for everyone = the policy default (15%).
 */
export class Migration20261227170200 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner" add column if not exists "payout_retention_bps" integer null;`);
    this.addSql(`alter table if exists "partner" drop constraint if exists "partner_payout_retention_bps_check";`);
    this.addSql(`alter table if exists "partner" add constraint "partner_payout_retention_bps_check" check ("payout_retention_bps" is null or ("payout_retention_bps" >= 0 and "payout_retention_bps" <= 10000));`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner" drop constraint if exists "partner_payout_retention_bps_check";`);
    this.addSql(`alter table if exists "partner" drop column if exists "payout_retention_bps";`);
  }
}
