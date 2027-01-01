import type { Context } from "@medusajs/framework/types"
import { InjectTransactionManager, MedusaContext, MedusaService } from "@medusajs/framework/utils"

import { teamChangeVerdict, type PartnerRole, type TeamVerdict } from "../../lib/partner-actor"
import Partner from "./models/partner"
import PartnerAdmin from "./models/partner-admin"
import PartnerTradeListing from "./models/partner-trade-listing"

export type TeamMemberChange = {
  /** The team member doing it (their `partner_admin` id). */
  actorId: string | null
  actorName?: string | null
  targetId: string
  change: { role?: PartnerRole; is_active?: boolean }
}

export type TeamMemberChangeResult =
  | { ok: true; admin: Record<string, any>; changed: boolean }
  | Extract<TeamVerdict, { ok: false }>

/** How many team changes a row remembers in `metadata.access_log`. */
const ACCESS_LOG_KEEP = 20

class PartnerService extends MedusaService({
    Partner,
    PartnerAdmin,
    PartnerTradeListing,
}) {
    constructor() {
        super(...arguments)
    }

    /**
     * Change a team member's role and/or switch their access off or on.
     *
     * The rules (owner only, never the last active owner, not yourself off:
     * `teamChangeVerdict`) are checked against the team rows read UNDER A ROW
     * LOCK, in the same transaction as the write. Two owners demoting each
     * other at the same moment therefore run one after the other, and the
     * second meets "this is the only owner" instead of leaving the partner
     * with none.
     *
     * A refusal is returned, not thrown, and writes nothing.
     * Who changed what is kept on the changed row: the last 20 changes, in
     * `metadata.access_log` (there is no audit table for a partner's team).
     */
    @InjectTransactionManager()
    async changeTeamMember(
        partnerId: string,
        input: TeamMemberChange,
        @MedusaContext() sharedContext: Context = {}
    ): Promise<TeamMemberChangeResult> {
        const manager = sharedContext.transactionManager as any
        const team: any[] = await manager.execute(
            `select "id", "email", "phone", "first_name", "last_name", "role", "is_active", "metadata", "created_at"
               from "partner_admin"
              where "partner_id" = ? and "deleted_at" is null
              order by "created_at" asc, "id" asc
                for update`,
            [partnerId]
        )
        const verdict = teamChangeVerdict({
            team,
            actorId: input.actorId,
            targetId: input.targetId,
            change: input.change,
        })
        if (!verdict.ok) return verdict

        const target = team.find((r) => r.id === input.targetId)
        const role = input.change.role ?? target.role
        const isActive = input.change.is_active ?? target.is_active
        const what: Record<string, { from: unknown; to: unknown }> = {}
        if (role !== target.role) what.role = { from: target.role, to: role }
        if (isActive !== target.is_active) what.is_active = { from: target.is_active, to: isActive }
        const publicRow = ({ metadata: _metadata, ...row }: any) => row
        if (!Object.keys(what).length) {
            return { ok: true, admin: publicRow(target), changed: false }
        }

        const metadata = target.metadata && typeof target.metadata === "object" ? target.metadata : {}
        const log = Array.isArray(metadata.access_log) ? metadata.access_log : []
        const nextMetadata = {
            ...metadata,
            access_log: [
                ...log,
                {
                    at: new Date().toISOString(),
                    by_admin_id: input.actorId,
                    by_name: input.actorName ?? null,
                    change: what,
                },
            ].slice(-ACCESS_LOG_KEEP),
        }
        await manager.execute(
            `update "partner_admin"
                set "role" = ?, "is_active" = ?, "metadata" = ?::jsonb, "updated_at" = now()
              where "id" = ? and "partner_id" = ?`,
            [role, isActive, JSON.stringify(nextMetadata), input.targetId, partnerId]
        )
        return { ok: true, admin: publicRow({ ...target, role, is_active: isActive }), changed: true }
    }
}

export default PartnerService
