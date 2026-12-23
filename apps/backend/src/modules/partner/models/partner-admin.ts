import { model } from "@medusajs/framework/utils"
import Partner from "./partner"

const PartnerAdmin = model.define("partner_admin", {
    id: model.id().primaryKey(),
    
    // Personal information
    first_name: model.text().searchable(),
    last_name: model.text().searchable(),
    email: model.text().unique().searchable(),
    phone: model.text().nullable(),

    // The person this login belongs to (#2886 S1). A plain id, not a link:
    // person lives in another module, and S2 replaces this with a membership
    // row. Null until the create flow or the backfill job sets it.
    person_id: model.text().nullable(),

    // UI preferences
    preferred_language: model.text().nullable(),

    // Authentication and status
    password_hash: model.text().nullable(),
    is_active: model.boolean().default(true),
    // Set when this login signs in (nothing wrote it before 2026-12-23).
    last_login: model.dateTime().nullable(),
    // Last use of the partner API by this login, written at most once per
    // 10 minutes (lib/partner-presence). Null = not seen since tracking began,
    // NOT "never".
    last_active_at: model.dateTime().nullable(),
    // Which app that last use came from. Null when it could not be told.
    last_active_client: model.enum(["web", "android", "ios"]).nullable(),
    
    // Relationship with Partner
    partner: model.belongsTo(() => Partner, {
        mappedBy: "admins",
    }),
    
    // Role and permissions
    role: model.enum(['owner', 'admin', 'manager'])
        .default('admin'),
    permissions: model.json().nullable(),
    
    // Metadata
    metadata: model.json().nullable()
})

export default PartnerAdmin
