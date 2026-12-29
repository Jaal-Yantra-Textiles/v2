import { Button, Heading, Input, Label, Select, Text, Textarea, clx, toast } from "@medusajs/ui"
import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useParams } from "react-router-dom"

import { FormSkeleton } from "../../../components/common/skeleton"
import { RouteDrawer, useRouteModal } from "../../../components/modals"
import { usePartnerDesign } from "../../../hooks/api/partner-designs"
import {
  useAmendEstimateRequest,
  useDesignEstimateRequests,
  type EstimateRequest,
} from "../../../hooks/api/partner-estimate-requests"
import { extractErrorMessage } from "../../../lib/extract-error-message"
import { MAX_PHOTOS_PER_STAGE, askPatch, canChangeAsk, type AskFields } from "../../../lib/estimate-request-draft"

type Photo = { id: string; url: string }

/** Add what a sent ask left out. Open until the first maker answers it. */
export const DesignEstimateChange = () => {
  const { t } = useTranslation()
  const { id = "", requestId = "" } = useParams()
  const { design, isPending: designPending } = usePartnerDesign(id)
  const { estimate_requests, isPending } = useDesignEstimateRequests(id)
  const request = estimate_requests.find((r) => r.id === requestId)
  const photos = (((design as any)?.media_files ?? []) as Photo[]).filter((m) => !!m?.id && !!m?.url)

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading>{t("partner.designs.changeAsk.heading")}</Heading>
        </RouteDrawer.Title>
        <RouteDrawer.Description className="txt-small text-ui-fg-subtle">
          {t("partner.designs.changeAsk.text")}
        </RouteDrawer.Description>
      </RouteDrawer.Header>
      {isPending || designPending ? (
        <FormSkeleton fields={5} />
      ) : request && canChangeAsk(request) ? (
        <ChangeForm designId={id} request={request} photos={photos} />
      ) : (
        <RouteDrawer.Body>
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.designs.changeAsk.closed")}
          </Text>
        </RouteDrawer.Body>
      )}
    </RouteDrawer>
  )
}

const ChangeForm = ({ designId, request, photos }: { designId: string; request: EstimateRequest; photos: Photo[] }) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const f = request.facets
  const [before] = useState<AskFields>(() => ({
    size: f.size ?? "",
    material: f.material ?? "",
    complexity: f.complexity ?? "",
    finishes: (f.finishes ?? []).join(", "),
    style: f.style_text ?? "",
    note: request.note ?? "",
    photoIds: request.reference_media_ids,
  }))
  const [ask, setAsk] = useState(before)
  const put = (change: Partial<AskFields>) => setAsk((now) => ({ ...now, ...change }))
  const patch = askPatch(before, ask)
  const save = useAmendEstimateRequest(designId, request.id)

  const onSave = async () => {
    if (!patch) return
    try {
      const { notified } = await save.mutateAsync(patch)
      toast.success(t("partner.designs.changeAsk.saved", { count: notified }))
      handleSuccess()
    } catch (e) {
      toast.error(extractErrorMessage(e))
    }
  }

  return (
    <>
      <RouteDrawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
        <Text size="small">
          {t("partner.designs.changeAsk.fixed", { quantity: f.quantity, work: f.technique.replace(/_/g, " ") })}
        </Text>
        <Field id="ask-size" label={t("partner.designs.askMakers.fields.size")}>
          <Input id="ask-size" maxLength={200} value={ask.size} onChange={(e) => put({ size: e.target.value })} />
        </Field>
        <Field id="ask-material" label={t("partner.designs.askMakers.fields.material")}>
          <Input id="ask-material" maxLength={200} value={ask.material} onChange={(e) => put({ material: e.target.value })} />
        </Field>
        <Field id="ask-complexity" label={t("partner.designs.askMakers.fields.complexity")}>
          <Select value={ask.complexity} onValueChange={(v) => put({ complexity: v as AskFields["complexity"] })}>
            <Select.Trigger id="ask-complexity">
              <Select.Value placeholder={t("partner.designs.askMakers.fields.complexityPlaceholder")} />
            </Select.Trigger>
            <Select.Content>
              {(["simple", "moderate", "complex"] as const).map((v) => (
                <Select.Item key={v} value={v}>
                  {t(`partner.designs.askMakers.fields.${v}`)}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
        </Field>
        <Field id="ask-finishes" label={t("partner.designs.askMakers.fields.finishes")}>
          <Input
            id="ask-finishes"
            value={ask.finishes}
            placeholder={t("partner.designs.askMakers.fields.finishesPlaceholder")}
            onChange={(e) => put({ finishes: e.target.value })}
          />
        </Field>
        <Field id="ask-style" label={t("partner.designs.askMakers.fields.style")}>
          <Textarea id="ask-style" rows={4} maxLength={2000} value={ask.style} onChange={(e) => put({ style: e.target.value })} />
        </Field>
        <Field id="ask-note" label={t("partner.designs.askMakers.fields.note")}>
          <Textarea id="ask-note" rows={3} maxLength={2000} value={ask.note} onChange={(e) => put({ note: e.target.value })} />
        </Field>
        {photos.length ? (
          <div className="flex flex-col gap-y-2">
            <Text size="small" leading="compact" weight="plus">
              {t("partner.designs.askMakers.photos.label", { count: ask.photoIds.length })}
            </Text>
            <div className="flex flex-wrap gap-2">
              {photos.map((p) => {
                const on = ask.photoIds.includes(p.id)
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    disabled={!on && ask.photoIds.length >= MAX_PHOTOS_PER_STAGE}
                    onClick={() =>
                      put({ photoIds: on ? ask.photoIds.filter((x) => x !== p.id) : [...ask.photoIds, p.id] })
                    }
                    className={clx(
                      "size-16 shrink-0 overflow-hidden rounded-md border-2",
                      on ? "border-ui-border-interactive" : "border-transparent opacity-50"
                    )}
                  >
                    <img src={p.url} alt={t("partner.designs.askMakers.photos.alt")} className="size-full object-cover" />
                  </button>
                )
              })}
            </div>
          </div>
        ) : null}
      </RouteDrawer.Body>
      <RouteDrawer.Footer>
        <RouteDrawer.Close asChild>
          <Button size="small" variant="secondary">
            {t("actions.cancel")}
          </Button>
        </RouteDrawer.Close>
        <Button size="small" disabled={!patch} isLoading={save.isPending} onClick={() => void onSave()}>
          {t("partner.designs.changeAsk.save")}
        </Button>
      </RouteDrawer.Footer>
    </>
  )
}

const Field = ({ id, label, children }: { id: string; label: string; children: ReactNode }) => (
  <div className="flex flex-col gap-y-2">
    <Label size="small" weight="plus" htmlFor={id}>
      {label}
    </Label>
    {children}
  </div>
)
