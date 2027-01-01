import type { Context } from "@medusajs/framework/types"
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  MedusaService,
  generateEntityId,
} from "@medusajs/framework/utils"

import AccessAssignment from "./models/access-assignment"
import AccessChange from "./models/access-change"
import AccessRefusal from "./models/access-refusal"
import AccessRole from "./models/access-role"
import AccessRolePermission from "./models/access-role-permission"

export type AccessActor = { type: string; id: string }
export type AccessSubject = { type: string; id: string }

export const LAST_FULL_ACCESS_MESSAGE =
  "This is the only person with Full access. Give Full access to someone else first."

/** The ready-made role that may do everything. Mirrors `src/lib/access/ready-made-roles.ts`. */
const FULL_ACCESS_ROLE_ID = "accrole_full_access"

/**
 * JYT's own roles and permissions. The rules (who may grant what) live in
 * `src/lib/access/`; this service only stores, and it writes the
 * `access_change` row in the SAME transaction as the change it describes.
 */
class AccessService extends MedusaService({
  AccessRole,
  AccessRolePermission,
  AccessAssignment,
  AccessChange,
  AccessRefusal,
}) {
  async assignmentFor(subject: AccessSubject): Promise<any | null> {
    const rows = await this.listAccessAssignments({ subject_type: subject.type, subject_id: subject.id })
    return rows?.[0] ?? null
  }

  /** A custom role and its grid, or null. */
  async customRole(id: string): Promise<{ role: any; grid: Record<string, string> } | null> {
    const [role] = await this.listAccessRoles({ id })
    if (!role) return null
    const perms = await this.listAccessRolePermissions({ role_id: id })
    return { role, grid: Object.fromEntries((perms as any[]).map((p) => [p.area, p.level])) }
  }

  /** Create or change a custom role, its grid, and the record of who did it. */
  @InjectTransactionManager()
  async saveRole(
    input: { id?: string; name: string; description?: string | null; grid: Record<string, string>; side?: string },
    actor: AccessActor,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<any> {
    let before: any = null
    let role: any
    if (input.id) {
      const [existing] = await this.listAccessRoles({ id: input.id }, {}, sharedContext)
      if (!existing) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Role not found")
      const old = await this.listAccessRolePermissions({ role_id: input.id }, {}, sharedContext)
      before = {
        name: existing.name,
        description: existing.description,
        grid: Object.fromEntries((old as any[]).map((p) => [p.area, p.level])),
      }
      ;[role] = await this.updateAccessRoles(
        [{ id: input.id, name: input.name, description: input.description ?? null }],
        sharedContext
      )
      if (old.length) {
        await this.deleteAccessRolePermissions((old as any[]).map((p) => p.id), sharedContext)
      }
    } else {
      ;[role] = await this.createAccessRoles(
        [{ name: input.name, description: input.description ?? null, side: input.side ?? "staff", created_by: actor.id }],
        sharedContext
      )
    }
    const rows = Object.entries(input.grid)
      .filter(([, level]) => level && level !== "none")
      .map(([area, level]) => ({ role_id: role.id, area, level }))
    if (rows.length) await this.createAccessRolePermissions(rows, sharedContext)
    await this.createAccessChanges(
      [{
        actor_type: actor.type,
        actor_id: actor.id,
        action: input.id ? "role_updated" : "role_created",
        role_id: role.id,
        detail: { before, after: { name: input.name, description: input.description ?? null, grid: input.grid } },
      }],
      sharedContext
    )
    return role
  }

  /** Delete a custom role nobody holds or is trying out. */
  @InjectTransactionManager()
  async removeRole(id: string, actor: AccessActor, @MedusaContext() sharedContext: Context = {}): Promise<void> {
    const [existing] = await this.listAccessRoles({ id }, {}, sharedContext)
    if (!existing) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Role not found")
    const held = await this.listAccessAssignments({ $or: [{ role_id: id }, { trial_role_id: id }] } as any, {}, sharedContext)
    if (held.length) {
      throw new MedusaError(
        MedusaError.Types.FORBIDDEN,
        `${held.length} ${held.length === 1 ? "person has" : "people have"} this role. Give them another role first.`
      )
    }
    const perms = await this.listAccessRolePermissions({ role_id: id }, {}, sharedContext)
    if (perms.length) await this.deleteAccessRolePermissions((perms as any[]).map((p) => p.id), sharedContext)
    await this.deleteAccessRoles([id], sharedContext)
    await this.createAccessChanges(
      [{ actor_type: actor.type, actor_id: actor.id, action: "role_deleted", role_id: id, detail: { before: { name: existing.name } } }],
      sharedContext
    )
  }

  /**
   * Give a subject a role and/or a trial role, and record it.
   *
   * `role_id` / `trial_role_id` left `undefined` are not touched; `null` clears.
   *
   * The last Full access holder cannot lose the role. `otherActiveHolders` is
   * asked INSIDE the transaction, after a lock that makes two such changes
   * wait for each other: without it, two holders demoting each other at the
   * same moment would both pass the check and leave nobody.
   */
  @InjectTransactionManager()
  async setAssignment(
    input: {
      subject: AccessSubject
      role_id?: string | null
      trial_role_id?: string | null
      /** The user ids, out of those given, that exist and are not suspended. */
      activeUserIds?: (ids: string[]) => Promise<string[]>
    },
    actor: AccessActor,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<any> {
    const manager = sharedContext.transactionManager as any
    await manager.execute(`select pg_advisory_xact_lock(hashtext('jyt_access_full_access'))`)

    const [existing] = await this.listAccessAssignments(
      { subject_type: input.subject.type, subject_id: input.subject.id },
      {},
      sharedContext
    )
    const roleBefore: string | null = existing?.role_id ?? null
    const trialBefore: string | null = existing?.trial_role_id ?? null
    const roleAfter = input.role_id === undefined ? roleBefore : input.role_id
    const trialAfter = input.trial_role_id === undefined ? trialBefore : input.trial_role_id

    if (roleBefore === FULL_ACCESS_ROLE_ID && roleAfter !== FULL_ACCESS_ROLE_ID && input.subject.type === "user") {
      const holders = await this.listAccessAssignments(
        { subject_type: "user", role_id: FULL_ACCESS_ROLE_ID },
        {},
        sharedContext
      )
      const others = (holders as any[]).map((h) => h.subject_id).filter((id) => id !== input.subject.id)
      const active = input.activeUserIds ? await input.activeUserIds(others) : others
      if (!active.length) throw new MedusaError(MedusaError.Types.FORBIDDEN, LAST_FULL_ACCESS_MESSAGE)
    }

    let row: any
    if (existing) {
      ;[row] = await this.updateAccessAssignments(
        [{ id: existing.id, role_id: roleAfter, trial_role_id: trialAfter, assigned_by: actor.id }],
        sharedContext
      )
    } else {
      ;[row] = await this.createAccessAssignments(
        [{
          subject_type: input.subject.type,
          subject_id: input.subject.id,
          role_id: roleAfter,
          trial_role_id: trialAfter,
          assigned_by: actor.id,
        }],
        sharedContext
      )
    }
    await this.createAccessChanges(
      [{
        actor_type: actor.type,
        actor_id: actor.id,
        action: roleAfter !== roleBefore ? "assignment_set" : "trial_set",
        role_id: roleAfter !== roleBefore ? roleAfter : trialAfter,
        subject_type: input.subject.type,
        subject_id: input.subject.id,
        role_before: roleBefore,
        role_after: roleAfter,
        trial_before: trialBefore,
        trial_after: trialAfter,
      }],
      sharedContext
    )
    return row
  }

  /** One row per person, route and day; a repeat only raises the count. */
  @InjectTransactionManager()
  async recordRefusal(
    input: {
      subject: AccessSubject
      role_id: string | null
      method: string
      route: string
      area: string
      level_needed: string
      blocked: boolean
      day?: string
    },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    const manager = sharedContext.transactionManager as any
    const day = input.day ?? new Date().toISOString().slice(0, 10)
    await manager.execute(
      `insert into "access_refusal"
         ("id", "subject_type", "subject_id", "role_id", "method", "route", "area", "level_needed", "day", "count", "blocked", "last_at")
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, now())
       on conflict ("subject_type", "subject_id", "method", "route", "day", "blocked") where deleted_at is null
       do update set "count" = "access_refusal"."count" + 1, "last_at" = now(), "updated_at" = now(),
                     "role_id" = excluded."role_id", "area" = excluded."area", "level_needed" = excluded."level_needed"`,
      [
        generateEntityId("", "accref"),
        input.subject.type,
        input.subject.id,
        input.role_id,
        input.method,
        input.route,
        input.area,
        input.level_needed,
        day,
        input.blocked,
      ]
    )
  }
}

export default AccessService
