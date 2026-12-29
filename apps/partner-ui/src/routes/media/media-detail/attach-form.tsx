import { Button, Label, Select, toast } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Combobox } from "../../../components/inputs/combobox"
import { StackedDrawer, useStackedModal } from "../../../components/modals"
import { usePartnerDesigns } from "../../../hooks/api/partner-designs"
import { useAttachMedia, type AttachTarget, type MediaUse } from "../../../hooks/api/partner-media"
import { usePartnerProductionRuns } from "../../../hooks/api/partner-production-runs"
import { usePartnerStores } from "../../../hooks/api/partner-stores"
import { useProducts } from "../../../hooks/api/products"
import { useDebouncedSearch } from "../../../hooks/use-debounced-search"
import { useInstanceState } from "../../../lib/client/instance"

type Option = { value: string; label: string; thumbnail?: string | null }

/**
 * Put the file on a design, a work order or a product. Closed until asked for.
 *
 * Products are offered only when the partner has a store that JYT itself runs:
 * a store on its own server keeps its products there, and this library cannot
 * reach them (photos are added on the product page instead).
 */
export const AttachForm = ({ fileId, uses }: { fileId: string; uses: MediaUse[] }) => {
  const { t } = useTranslation()
  const { setIsOpen } = useStackedModal()
  const [type, setType] = useState<AttachTarget>("design")
  const [target, setTarget] = useState<string>()

  const { stores } = usePartnerStores()
  const ownServer = useInstanceState().status !== "none"
  const storeId = ownServer ? undefined : stores?.[0]?.id
  const kinds: AttachTarget[] = ["design", "production_run", ...(storeId ? (["product"] as const) : [])]

  const attach = useAttachMedia(fileId)

  const already = new Set(uses.filter((u) => u.type === type).map((u) => u.id))
  const pick = { value: target, onChange: setTarget, already }

  return (
    <StackedDrawer id="attach-media">
      <StackedDrawer.Trigger asChild>
        <Button size="small" variant="secondary" className="self-start">
          {t("partner.media.addTo")}
        </Button>
      </StackedDrawer.Trigger>
      <StackedDrawer.Content aria-describedby={undefined}>
        <StackedDrawer.Header>
          <StackedDrawer.Title>{t("partner.media.addTo")}</StackedDrawer.Title>
        </StackedDrawer.Header>
        <StackedDrawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="attach-kind">
              {t("partner.media.addToKind")}
            </Label>
            <Select
              value={type}
              onValueChange={(v) => {
                setType(v as AttachTarget)
                setTarget(undefined)
              }}
            >
              <Select.Trigger id="attach-kind">
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                {kinds.map((k) => (
                  <Select.Item key={k} value={k}>
                    {t(`partner.media.places.${k}`)}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="attach-target">
              {t("partner.media.addToWhich")}
            </Label>
            {type === "design" ? (
              <DesignPicker {...pick} />
            ) : type === "production_run" ? (
              <RunPicker {...pick} />
            ) : (
              <ProductPicker {...pick} />
            )}
          </div>
        </StackedDrawer.Body>
        <StackedDrawer.Footer>
          <StackedDrawer.Close asChild>
            <Button size="small" variant="secondary">
              {t("actions.cancel")}
            </Button>
          </StackedDrawer.Close>
          <Button
            size="small"
            disabled={!target}
            isLoading={attach.isPending}
            onClick={() =>
              attach.mutate(
                {
                  target_type: type,
                  target_id: target!,
                  ...(type === "product" && { store_id: storeId }),
                },
                {
                  onSuccess: () => {
                    toast.success(t("partner.media.added"))
                    setTarget(undefined)
                    setIsOpen("attach-media", false)
                  },
                  onError: (e) => {
                    toast.error(e.message)
                  },
                }
              )
            }
          >
            {t("partner.media.add")}
          </Button>
        </StackedDrawer.Footer>
      </StackedDrawer.Content>
    </StackedDrawer>
  )
}

type PickerProps = {
  value?: string
  onChange: (v?: string) => void
  already: Set<string>
}

const Picker = ({
  options,
  already,
  ...props
}: PickerProps & {
  options: Option[]
  searchValue?: string
  onSearchValueChange?: (v: string) => void
}) => {
  const { t } = useTranslation()
  return (
    <Combobox
      id="attach-target"
      placeholder={t("partner.media.addToSearch")}
      options={options.filter((o) => !already.has(o.value))}
      {...props}
    />
  )
}

const DesignPicker = (props: PickerProps) => {
  const { searchValue, onSearchValueChange, query } = useDebouncedSearch()
  const { designs } = usePartnerDesigns({ q: query, limit: 30 })
  return (
    <Picker
      {...props}
      searchValue={searchValue}
      onSearchValueChange={onSearchValueChange}
      options={designs.map((d) => ({
        value: d.id,
        label: d.name || d.id,
        thumbnail: d.thumbnail_url,
      }))}
    />
  )
}

/** Open work only: a finished or cancelled one takes no more photos. */
const RunPicker = (props: PickerProps) => {
  const { t } = useTranslation()
  const { production_runs } = usePartnerProductionRuns({ limit: 100 })
  const { designs } = usePartnerDesigns({ limit: 100 })
  const names = new Map(designs.map((d) => [d.id, d.name]))
  return (
    <Picker
      {...props}
      options={production_runs
        .filter((r) => r.design_id && !["completed", "cancelled"].includes(String(r.status)))
        .map((r) => ({
          value: r.id,
          label: t("partner.media.runLabel", {
            name: names.get(r.design_id!) || r.id.slice(-6).toUpperCase(),
            quantity: r.quantity ?? 0,
          }),
        }))}
    />
  )
}

const ProductPicker = (props: PickerProps) => {
  const { products } = useProducts()
  return (
    <Picker
      {...props}
      options={(products ?? []).map((p) => ({
        value: p.id,
        label: p.title,
        thumbnail: p.thumbnail,
      }))}
    />
  )
}
