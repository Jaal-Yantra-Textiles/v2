import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261227140512 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "email_template" add column if not exists "metadata" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "email_template" drop column if exists "metadata";`);
  }

}
