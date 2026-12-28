import { PencilSquare, Trash } from "@medusajs/icons"
import { Button, Container, Drawer, Heading, Input, Label, Text, Textarea, toast, usePrompt } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { ActionMenu } from "../../../components/common/action-menu"
import {
  useDeletePartnerTaskTemplate,
  usePartnerTaskTemplates,
  useSavePartnerTaskTemplate,
  type PartnerTaskTemplate,
} from "../../../hooks/api/partner-task-templates"
import { extractErrorMessage } from "../../../lib/extract-error-message"

/** Settings → Production runs: the partner's own steps. JYT's are offered in the picker and not listed here. */
export const StepTemplatesSection = () => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const { data, isPending, isError, refetch } = usePartnerTaskTemplates()
  const remove = useDeletePartnerTaskTemplate()
  /** "new", or the step being edited. */
  const [editing, setEditing] = useState<"new" | PartnerTaskTemplate | null>(null)
  const own = (data?.task_templates ?? []).filter((x) => x.editable)

  const onDelete = async (x: PartnerTaskTemplate) => {
    const ok = await prompt({
      title: t("partner.stepTemplates.deleteTitle", { name: x.name }),
      description: t("partner.stepTemplates.deleteText"),
      confirmText: t("actions.delete"),
      cancelText: t("actions.cancel"),
    })
    if (!ok) return
    try {
      await remove.mutateAsync(x.id)
      toast.success(t("partner.stepTemplates.deleted"))
    } catch (e) {
      toast.error(extractErrorMessage(e))
    }
  }

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between gap-x-4 px-6 py-4">
        <div>
          <Heading level="h2">{t("partner.stepTemplates.heading")}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.stepTemplates.subheading")}
          </Text>
        </div>
        <Button size="small" variant="secondary" className="shrink-0" onClick={() => setEditing("new")}>
          {t("partner.stepTemplates.add")}
        </Button>
      </div>

      {isPending ? (
        <Text size="small" className="text-ui-fg-subtle px-6 py-4">
          {t("partner.workOrders.runSteps.loading")}
        </Text>
      ) : isError ? (
        <div className="flex items-center justify-between gap-x-4 px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.workOrders.runSteps.loadError")}
          </Text>
          <Button size="small" variant="secondary" onClick={() => void refetch()}>
            {t("partner.workOrders.pieces.retry")}
          </Button>
        </div>
      ) : own.length === 0 ? (
        <Text size="small" className="text-ui-fg-subtle px-6 py-4">
          {t("partner.stepTemplates.empty")}
        </Text>
      ) : (
        own.map((x) => (
          <div key={x.id} className="flex items-center justify-between gap-x-4 px-6 py-4">
            <div className="flex min-w-0 flex-col">
              <Text size="small" leading="compact" weight="plus">
                {x.name}
              </Text>
              {x.description ? (
                <Text size="small" className="text-ui-fg-subtle truncate">
                  {x.description}
                </Text>
              ) : null}
            </div>
            <ActionMenu
              groups={[
                { actions: [{ icon: <PencilSquare />, label: t("actions.edit"), onClick: () => setEditing(x) }] },
                { actions: [{ icon: <Trash />, label: t("actions.delete"), onClick: () => void onDelete(x) }] },
              ]}
            />
          </div>
        ))
      )}

      {editing ? (
        <StepDrawer step={editing === "new" ? null : editing} onClose={() => setEditing(null)} />
      ) : null}
    </Container>
  )
}

const StepDrawer = ({ step, onClose }: { step: PartnerTaskTemplate | null; onClose: () => void }) => {
  const { t } = useTranslation()
  const [name, setName] = useState(step?.name ?? "")
  const [description, setDescription] = useState(step?.description ?? "")
  const save = useSavePartnerTaskTemplate(step?.id)

  const onSave = async () => {
    try {
      await save.mutateAsync({ name: name.trim(), description: description.trim() })
      toast.success(t("partner.stepTemplates.saved"))
      onClose()
    } catch (e) {
      toast.error(extractErrorMessage(e))
    }
  }

  return (
    <Drawer open onOpenChange={(open) => !open && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>{t(step ? "partner.stepTemplates.editTitle" : "partner.stepTemplates.addTitle")}</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-6 overflow-y-auto">
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="step-name">
              {t("partner.stepTemplates.name")}
            </Label>
            <Input
              id="step-name"
              value={name}
              maxLength={120}
              placeholder={t("partner.stepTemplates.namePlaceholder")}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="step-description">
              {t("partner.stepTemplates.description")}
            </Label>
            <Textarea
              id="step-description"
              rows={4}
              value={description}
              maxLength={2000}
              placeholder={t("partner.stepTemplates.descriptionPlaceholder")}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </Drawer.Body>
        <Drawer.Footer>
          <Button size="small" variant="secondary" onClick={onClose}>
            {t("actions.cancel")}
          </Button>
          <Button size="small" isLoading={save.isPending} disabled={!name.trim()} onClick={onSave}>
            {t("actions.save")}
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}
