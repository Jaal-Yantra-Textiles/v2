import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** The hand work inside a brief step's price: days at a day rate (#2608). */
export class Migration20261221090000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief_step" add column if not exists "work_label" text null, add column if not exists "work_days" real null, add column if not exists "work_day_rate" real null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief_step" drop column if exists "work_label", drop column if exists "work_days", drop column if exists "work_day_rate";`);
  }

}
