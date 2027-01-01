import { defineRouteConfig } from "@medusajs/admin-sdk"
import {
  Badge,
  Button,
  Container,
  Drawer,
  FocusModal,
  Heading,
  Input,
  Label,
  ProgressTabs,
  Skeleton,
  Text,
  Textarea,
  toast,
  usePrompt,
} from "@medusajs/ui"
import { ShieldCheck } from "@medusajs/icons"
import { useState } from "react"

import { AccessNotice } from "../../../components/access/access-notice"
import { RoleGrid } from "../../../components/access/role-grid"
import {
  useAccessMe,
  useAccessRoles,
  useDeleteAccessRole,
  useSaveAccessRole,
  type AccessAreaInfo,
  type AccessGrid,
  type AccessRole,
} from "../../../hooks/api/access"

/**
 * Settings → Roles. A role is a named grid: for each area, how far its holder
 * may go. Ready-made roles cannot be edited, only copied.
 */

type Draft = { id?: string; name: string; description: string; grid: AccessGrid }

const emptyGrid = (areas: AccessAreaInfo[]): AccessGrid => Object.fromEntries(areas.map((a) => [a.id, "none"])) as AccessGrid

const RoleForm = ({
  draft,
  areas,
  onClose,
}: {
  draft: Draft
  areas: AccessAreaInfo[]
  onClose: () => void
}) => {
  const [step, setStep] = useState<"name" | "areas">("name")
  const [name, setName] = useState(draft.name)
  const [description, setDescription] = useState(draft.description)
  const [grid, setGrid] = useState<AccessGrid>(draft.grid)
  const save = useSaveAccessRole()
  const nameOk = name.trim().length >= 2

  const submit = () =>
    save.mutate(
      { id: draft.id, name: name.trim(), description: description.trim() || null, grid },
      {
        onSuccess: () => {
          toast.success(draft.id ? "Role saved" : "Role created")
          onClose()
        },
        onError: (e: any) => toast.error(e?.message || "Could not save the role"),
      }
    )

  return (
    <FocusModal open onOpenChange={(open) => !open && onClose()}>
      <FocusModal.Content>
        <ProgressTabs
          value={step}
          onValueChange={(v) => setStep(v as "name" | "areas")}
          className="flex h-full flex-col overflow-hidden"
        >
          <FocusModal.Header>
            <FocusModal.Title className="sr-only">{draft.id ? "Edit role" : "New role"}</FocusModal.Title>
            <div className="-my-2 w-full border-l">
              <ProgressTabs.List className="flex w-full items-center justify-start">
                <ProgressTabs.Trigger value="name" status={nameOk ? "completed" : "in-progress"}>
                  Name
                </ProgressTabs.Trigger>
                <ProgressTabs.Trigger value="areas" disabled={!nameOk} status={step === "areas" ? "in-progress" : "not-started"}>
                  Areas
                </ProgressTabs.Trigger>
              </ProgressTabs.List>
            </div>
          </FocusModal.Header>
          <FocusModal.Body className="size-full overflow-hidden">
            <ProgressTabs.Content value="name" className="size-full overflow-y-auto data-[state=inactive]:hidden">
              <div className="mx-auto flex w-full max-w-[560px] flex-col gap-y-6 px-6 py-12">
                <div>
                  <Heading>{draft.id ? "Edit role" : "New role"}</Heading>
                  <Text size="small" className="text-ui-fg-subtle">
                    Give the role a name people will recognise, for example "Dispatch desk".
                  </Text>
                </div>
                <div className="flex flex-col gap-y-2">
                  <Label htmlFor="role-name">Name</Label>
                  <Input id="role-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoFocus />
                </div>
                <div className="flex flex-col gap-y-2">
                  <Label htmlFor="role-description">What is it for? (optional)</Label>
                  <Textarea id="role-description" value={description} maxLength={240} onChange={(e) => setDescription(e.target.value)} />
                </div>
              </div>
            </ProgressTabs.Content>
            <ProgressTabs.Content value="areas" className="size-full overflow-y-auto data-[state=inactive]:hidden">
              <div className="mx-auto flex w-full max-w-[760px] flex-col gap-y-6 px-6 py-12">
                <div>
                  <Heading>What can "{name.trim()}" do?</Heading>
                  <Text size="small" className="text-ui-fg-subtle">
                    Pick one level for each area. A role cannot reach further than your own.
                  </Text>
                </div>
                <RoleGrid areas={areas} grid={grid} onChange={(area, level) => setGrid((g) => ({ ...g, [area]: level }))} />
              </div>
            </ProgressTabs.Content>
          </FocusModal.Body>
          <FocusModal.Footer>
            <div className="flex items-center justify-end gap-x-2">
              <Button variant="secondary" size="small" onClick={onClose}>
                Cancel
              </Button>
              {step === "name" ? (
                <Button size="small" disabled={!nameOk} onClick={() => setStep("areas")}>
                  Continue
                </Button>
              ) : (
                <Button size="small" isLoading={save.isPending} onClick={submit}>
                  {draft.id ? "Save role" : "Create role"}
                </Button>
              )}
            </div>
          </FocusModal.Footer>
        </ProgressTabs>
      </FocusModal.Content>
    </FocusModal>
  )
}

const RolesPage = () => {
  const { data, isLoading, isError } = useAccessRoles()
  const { data: meData } = useAccessMe()
  const remove = useDeleteAccessRole()
  const prompt = usePrompt()
  const [open, setOpen] = useState<AccessRole | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)

  const roles = data?.roles ?? []
  const areas = data?.areas ?? []
  const me = meData?.access
  const canChange = !!me && (me.full_access || me.mode === "off")

  const copy = (role: AccessRole) => {
    setOpen(null)
    setDraft({ name: `${role.name} (copy)`, description: role.description ?? "", grid: { ...role.grid } })
  }

  const onDelete = async (role: AccessRole) => {
    const ok = await prompt({
      title: `Delete "${role.name}"?`,
      description: "Nobody holds this role. Deleting it cannot be undone.",
      confirmText: "Delete role",
      cancelText: "Keep it",
    })
    if (!ok) return
    remove.mutate(role.id, {
      onSuccess: () => {
        toast.success("Role deleted")
        setOpen(null)
      },
      onError: (e: any) => toast.error(e?.message || "Could not delete the role"),
    })
  }

  return (
    <div className="flex flex-col gap-y-3">
      <AccessNotice />
      <Container className="divide-y p-0">
        <div className="flex items-center justify-between px-6 py-4">
          <div>
            <Heading>Roles</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              A role says what a person can see and do, area by area.
            </Text>
          </div>
          <Button size="small" variant="secondary" disabled={!canChange} onClick={() => setDraft({ name: "", description: "", grid: emptyGrid(areas) })}>
            New role
          </Button>
        </div>
        {isLoading && (
          <div className="flex flex-col gap-y-2 px-6 py-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        )}
        {isError && (
          <Text size="small" className="text-ui-fg-error px-6 py-4">
            Could not load the roles. Reload the page.
          </Text>
        )}
        {roles.map((role) => (
          <button
            key={role.id}
            type="button"
            onClick={() => setOpen(role)}
            className="hover:bg-ui-bg-base-hover flex w-full items-center justify-between gap-x-4 px-6 py-3 text-left"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-x-2">
                <Text size="small" weight="plus">{role.name}</Text>
                {role.ready_made && <Badge size="2xsmall">Ready-made</Badge>}
              </div>
              <Text size="small" className="text-ui-fg-subtle truncate">{role.description || "No description"}</Text>
            </div>
            <Text size="small" className="text-ui-fg-subtle shrink-0">
              {role.people === 1 ? "1 person" : `${role.people ?? 0} people`}
              {role.on_trial ? ` · ${role.on_trial} on trial` : ""}
            </Text>
          </button>
        ))}
      </Container>

      <Drawer open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <Drawer.Content>
          <Drawer.Header>
            <Drawer.Title>{open?.name}</Drawer.Title>
          </Drawer.Header>
          <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
            {open && (
              <>
                <Text size="small" className="text-ui-fg-subtle">{open.description || "No description"}</Text>
                {open.full_access && (
                  <Text size="small">
                    Full access also covers anything that has not been put in an area yet. At least one person always holds it.
                  </Text>
                )}
                <RoleGrid areas={areas} grid={open.grid} />
              </>
            )}
          </Drawer.Body>
          <Drawer.Footer>
            {open && !open.ready_made && (
              <>
                <Button variant="danger" size="small" disabled={!canChange || !!open.people || !!open.on_trial} onClick={() => onDelete(open)}>
                  Delete
                </Button>
                <Button
                  variant="secondary"
                  size="small"
                  disabled={!canChange}
                  onClick={() => {
                    setDraft({ id: open.id, name: open.name, description: open.description ?? "", grid: { ...open.grid } })
                    setOpen(null)
                  }}
                >
                  Edit
                </Button>
              </>
            )}
            {open && !open.full_access && (
              <Button size="small" variant="secondary" disabled={!canChange} onClick={() => copy(open)}>
                Copy to a new role
              </Button>
            )}
          </Drawer.Footer>
        </Drawer.Content>
      </Drawer>

      {draft && <RoleForm draft={draft} areas={areas} onClose={() => setDraft(null)} />}
    </div>
  )
}

export default RolesPage

export const config = defineRouteConfig({
  label: "Roles",
  icon: ShieldCheck,
})

export const handle = {
  breadcrumb: () => "Roles",
}
