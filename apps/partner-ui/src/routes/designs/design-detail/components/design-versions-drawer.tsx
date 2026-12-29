import { Badge, Button, Drawer, Label, Text, Textarea, toast } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useNavigate } from "react-router-dom"

import { ListSkeleton } from "../../../../components/common/skeleton"
import { useDesignVersions, useReviseDesign } from "../../../../hooks/api/design-revisions"
import type { PartnerDesign } from "../../../../hooks/api/partner-designs"
import { extractErrorMessage } from "../../../../lib/extract-error-message"
import { canRevise } from "../../../../lib/design-versions"

/** The design's versions, and making the next one. The version it came from is kept. */
export const DesignVersionsDrawer = ({ design, onClose }: { design: PartnerDesign; onClose: () => void }) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { data, isPending, isError } = useDesignVersions(design.id)
  const revise = useReviseDesign(design.id)
  const [notes, setNotes] = useState("")
  const open = canRevise(design.status)

  const save = async () => {
    try {
      const { design: made } = await revise.mutateAsync({ revision_notes: notes.trim() })
      toast.success(t("partner.designs.versions.made"))
      onClose()
      const id = made?.id ?? made?.design?.id
      if (id) navigate(`/designs/${id}`)
    } catch (e) {
      toast.error(extractErrorMessage(e))
    }
  }

  return (
    <Drawer open onOpenChange={(o) => !o && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>{t("partner.designs.versions.heading")}</Drawer.Title>
          <Drawer.Description className="txt-small text-ui-fg-subtle">
            {t(open ? "partner.designs.versions.text" : "partner.designs.versions.notYet")}
          </Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
          {open ? (
            <div className="flex flex-col gap-y-2">
              <Label size="small" weight="plus" htmlFor="version-notes">
                {t("partner.designs.versions.what")}
              </Label>
              <Textarea
                id="version-notes"
                rows={3}
                value={notes}
                placeholder={t("partner.designs.versions.placeholder")}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          ) : null}
          {isPending ? (
            <ListSkeleton rows={2} />
          ) : isError ? (
            <Text size="small" className="text-ui-fg-subtle">
              {t("partner.designs.versions.loadError")}
            </Text>
          ) : (
            <div className="shadow-borders-base divide-y rounded-lg">
              {[...data.lineage].reverse().map((v) => (
                <div key={v.id} className="flex items-start justify-between gap-x-4 px-4 py-3">
                  <div className="min-w-0">
                    {v.id === design.id ? (
                      <Text size="small" leading="compact" weight="plus">
                        {t("partner.designs.versions.n", { n: v.revision_number ?? 1 })}
                      </Text>
                    ) : (
                      <Link
                        to={`/designs/${v.id}`}
                        onClick={onClose}
                        className="txt-compact-small-plus text-ui-fg-interactive hover:text-ui-fg-interactive-hover"
                      >
                        {t("partner.designs.versions.n", { n: v.revision_number ?? 1 })}
                      </Link>
                    )}
                    {v.revision_notes ? (
                      <Text size="small" className="text-ui-fg-subtle mt-1 whitespace-pre-line break-words">
                        {v.revision_notes}
                      </Text>
                    ) : null}
                  </div>
                  <Badge size="2xsmall" color={v.id === design.id ? "blue" : "grey"} className="shrink-0">
                    {v.id === design.id
                      ? t("partner.designs.versions.thisOne")
                      : v.status === "Superseded"
                        ? t("partner.designs.versions.replaced")
                        : new Date(v.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Drawer.Body>
        <Drawer.Footer>
          <Button size="small" variant="secondary" onClick={onClose}>
            {t("actions.close")}
          </Button>
          {open ? (
            <Button size="small" disabled={!notes.trim()} isLoading={revise.isPending} onClick={() => void save()}>
              {t("partner.designs.versions.make")}
            </Button>
          ) : null}
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}
