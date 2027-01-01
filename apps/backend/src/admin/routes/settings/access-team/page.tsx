import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Badge, Button, Container, Drawer, Heading, Select, Skeleton, Text, toast, usePrompt } from "@medusajs/ui"
import { Users } from "@medusajs/icons"
import { useState } from "react"

import { AccessNotice } from "../../../components/access/access-notice"
import { RoleGrid } from "../../../components/access/role-grid"
import {
  useAccessMe,
  useAccessRoles,
  useAccessTeam,
  useAssignAccessRole,
  type AccessPerson,
  type AccessRole,
} from "../../../hooks/api/access"

/**
 * Settings → Team. Who holds which role, and which role each person is
 * trying out while roles are only being watched.
 */

const NONE = "__none__"

const RolePicker = ({
  value,
  roles,
  disabled,
  emptyLabel,
  onPick,
}: {
  value: string | null
  roles: AccessRole[]
  disabled: boolean
  emptyLabel: string
  onPick: (id: string | null) => void
}) => (
  <Select size="small" value={value ?? NONE} disabled={disabled} onValueChange={(v) => onPick(v === NONE ? null : v)}>
    <Select.Trigger className="w-48">
      <Select.Value />
    </Select.Trigger>
    <Select.Content>
      <Select.Item value={NONE}>{emptyLabel}</Select.Item>
      {roles.map((r) => (
        <Select.Item key={r.id} value={r.id}>
          {r.name}
        </Select.Item>
      ))}
    </Select.Content>
  </Select>
)

const TeamPage = () => {
  const team = useAccessTeam()
  const { data: rolesData } = useAccessRoles()
  const { data: meData } = useAccessMe()
  const assign = useAssignAccessRole()
  const prompt = usePrompt()
  const [open, setOpen] = useState<AccessPerson | null>(null)

  const roles = rolesData?.roles ?? []
  const areas = rolesData?.areas ?? []
  const me = meData?.access
  const canChange = !!me && (me.full_access || me.mode === "off")
  const people = team.data?.people ?? []
  const myId = me?.subject.id

  const change = async (person: AccessPerson, body: { role_id?: string | null; trial_role_id?: string | null }) => {
    if (body.role_id !== undefined) {
      const next = roles.find((r) => r.id === body.role_id)?.name ?? "no role"
      const ok = await prompt({
        title: `Change ${person.name}'s role?`,
        description: `${person.name} will have ${next === "no role" ? "no role" : `the role "${next}"`}. The change is recorded with your name.`,
        confirmText: "Change role",
        cancelText: "Cancel",
        variant: "confirmation",
      })
      if (!ok) return
    }
    assign.mutate(
      { subject_id: person.id, ...body },
      {
        onSuccess: () => toast.success(body.role_id !== undefined ? "Role changed" : "Trial role saved"),
        onError: (e: any) => toast.error(e?.message || "Could not save"),
      }
    )
  }

  const shown = open ? roles.find((r) => r.id === open.role_id) ?? null : null
  const trial = open ? roles.find((r) => r.id === open.trial_role_id) ?? null : null

  return (
    <div className="flex flex-col gap-y-3">
      <AccessNotice />
      {team.data?.nobody_has_full_access && (
        <div className="bg-ui-bg-subtle border-ui-border-base rounded-lg border px-4 py-3">
          <Text size="small">
            Nobody holds Full access yet, so every staff user counts as Full access. Give Full access to one person to start.
          </Text>
        </div>
      )}
      <Container className="divide-y p-0">
        <div className="px-6 py-4">
          <Heading>Team</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            The role is what counts. The trial role changes nothing for the person: it only shows, in the watch report, what that role would have refused.
          </Text>
        </div>
        {team.isLoading && (
          <div className="flex flex-col gap-y-2 px-6 py-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        )}
        {team.isError && (
          <Text size="small" className="text-ui-fg-error px-6 py-4">
            Could not load the team. Reload the page.
          </Text>
        )}
        {people.map((p) => (
          <div key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-6 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-x-2">
                <Text size="small" weight="plus">{p.name}</Text>
                {p.id === myId && <Badge size="2xsmall">You</Badge>}
                {p.suspended && <Badge size="2xsmall" color="red">Suspended</Badge>}
                {p.only_full_access_holder && <Badge size="2xsmall" color="orange">Only Full access</Badge>}
              </div>
              <Text size="small" className="text-ui-fg-subtle truncate">{p.email}</Text>
            </div>
            <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
              <div className="flex flex-col gap-y-1">
                <Text size="xsmall" className="text-ui-fg-subtle">Role</Text>
                <RolePicker
                  value={p.role_id}
                  roles={roles}
                  emptyLabel="No role"
                  disabled={!canChange || p.id === myId || p.only_full_access_holder || assign.isPending}
                  onPick={(id) => change(p, { role_id: id })}
                />
              </div>
              <div className="flex flex-col gap-y-1">
                <Text size="xsmall" className="text-ui-fg-subtle">Trial role</Text>
                <RolePicker
                  value={p.trial_role_id}
                  roles={roles.filter((r) => !r.full_access)}
                  emptyLabel="No trial"
                  disabled={!canChange || assign.isPending}
                  onPick={(id) => change(p, { trial_role_id: id })}
                />
              </div>
              <Button size="small" variant="transparent" onClick={() => setOpen(p)}>
                What can they do?
              </Button>
            </div>
          </div>
        ))}
      </Container>

      <Drawer open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <Drawer.Content>
          <Drawer.Header>
            <Drawer.Title>What {open?.name} can do</Drawer.Title>
          </Drawer.Header>
          <Drawer.Body className="flex flex-col gap-y-6 overflow-y-auto">
            {open && (
              <>
                <div className="flex flex-col gap-y-2">
                  <Text size="small" weight="plus">Role: {shown?.name ?? "No role"}</Text>
                  {shown ? (
                    <RoleGrid areas={areas} grid={shown.grid} />
                  ) : (
                    <Text size="small" className="text-ui-fg-subtle">
                      No role. Once roles are switched on, this person will be able to open only their own profile.
                    </Text>
                  )}
                </div>
                {trial && (
                  <div className="flex flex-col gap-y-2">
                    <Text size="small" weight="plus">Trying out: {trial.name}</Text>
                    <RoleGrid areas={areas} grid={trial.grid} />
                  </div>
                )}
              </>
            )}
          </Drawer.Body>
        </Drawer.Content>
      </Drawer>
    </div>
  )
}

export default TeamPage

export const config = defineRouteConfig({
  label: "Team roles",
  icon: Users,
})

export const handle = {
  breadcrumb: () => "Team roles",
}
