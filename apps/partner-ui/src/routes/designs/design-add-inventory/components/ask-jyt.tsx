import { Button, Heading, Input, Label, StatusBadge, Text, Textarea, toast } from "@medusajs/ui"
import { FormEvent, ReactNode, useId, useState } from "react"
import { useTranslation } from "react-i18next"

import { JytMaterialFace, shortUnit } from "../../../../components/jyt-material"
import { JytAskMaterial } from "../../../../hooks/api/partner-jyt-materials"
import { MaterialAsk, useCloseMaterialAsk, useCreateMaterialAsk } from "../../../../hooks/api/partner-material-asks"

const useText = () => {
  const { t } = useTranslation()
  return (key: string, values?: Record<string, unknown>) => t(`partner.designs.askJyt.${key}` as any, values as any) as unknown as string
}

const today = () => {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

/** Ask JYT for one of its fabrics, or for one in your own words. */
export const AskJytForm = ({
  designId,
  material,
  defaultQuantity,
  onDone,
}: {
  designId: string
  material: JytAskMaterial | null
  defaultQuantity?: string | null
  onDone: () => void
}) => {
  const tt = useText()
  const id = useId()
  const unit = shortUnit(material ? material.unit : "Meter")
  const [fabric, setFabric] = useState("")
  const [quantity, setQuantity] = useState(Number(defaultQuantity) > 0 ? String(Number(defaultQuantity)) : "")
  const [neededBy, setNeededBy] = useState("")
  const [note, setNote] = useState("")
  const { mutateAsync, isPending } = useCreateMaterialAsk()
  const ready = Number(quantity) > 0 && (!!material || !!fabric.trim())

  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (!ready) return
    await mutateAsync({
      design_id: designId,
      ...(material ? { inventory_item_id: material.id } : { fabric: fabric.trim() }),
      quantity: Number(quantity),
      ...(neededBy ? { needed_by: neededBy } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    })
      .then(() => {
        toast.success(tt("sent"))
        onDone()
      })
      .catch((err) => toast.error(err.message))
  }

  const field = (key: string, control: ReactNode) => (
    <div className="flex min-w-0 flex-1 flex-col gap-y-1">
      <Label size="xsmall" htmlFor={`${id}-${key}`}>
        {tt(key, { unit })}
      </Label>
      {control}
    </div>
  )

  return (
    <form onSubmit={send} className="mx-auto flex max-w-2xl flex-col gap-y-4 px-4 py-6">
      {material ? <JytMaterialFace m={material} wide /> : <Heading level="h2">{tt("other")}</Heading>}
      <Text size="small" className="text-ui-fg-subtle">
        {tt("hint")}
      </Text>
      {material
        ? null
        : field(
            "fabric",
            <Input id={`${id}-fabric`} size="small" maxLength={200} placeholder={tt("fabricExample")} value={fabric} onChange={(e) => setFabric(e.target.value)} />
          )}
      <div className="flex gap-x-2">
        {field(
          "quantity",
          <Input id={`${id}-quantity`} type="number" inputMode="decimal" min={0} step="any" size="small" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        )}
        {field(
          "neededBy",
          <Input id={`${id}-neededBy`} type="date" min={today()} size="small" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} />
        )}
      </div>
      {field("note", <Textarea id={`${id}-note`} rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />)}
      <div className="flex justify-end gap-x-2">
        <Button type="button" size="small" variant="secondary" onClick={onDone}>
          {tt("back")}
        </Button>
        <Button type="submit" size="small" isLoading={isPending} disabled={!ready}>
          {tt("send")}
        </Button>
      </div>
    </form>
  )
}

/** Fabrics JYT knows but cannot give now, a way to ask for any other, and what was asked for this design. */
export const AskJytSection = ({
  materials,
  asks,
  onAsk,
}: {
  materials: JytAskMaterial[]
  asks: MaterialAsk[]
  onAsk: (material: JytAskMaterial | null) => void
}) => {
  const tt = useText()
  const { mutate: close, isPending } = useCloseMaterialAsk()
  const shown = asks.filter((a) => a.status !== "closed")
  return (
    <div className="flex flex-col gap-y-4 border-t p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Heading level="h2">{tt("heading")}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {tt("hint")}
          </Text>
        </div>
        <Button size="small" variant="secondary" onClick={() => onAsk(null)}>
          {tt("other")}
        </Button>
      </div>
      {shown.length ? (
        <div className="shadow-elevation-card-rest divide-y rounded-lg">
          {shown.map((a) => (
            <div key={a.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
              <div className="min-w-0 flex-1">
                <Text size="small" weight="plus">
                  {tt("asked", { amount: a.quantity, unit: shortUnit(a.unit), fabric: a.fabric })}
                </Text>
                {a.answer ? (
                  <Text size="small" className="whitespace-pre-wrap break-words">
                    {a.answer}
                  </Text>
                ) : null}
              </div>
              <div className="flex items-center gap-x-2">
                <StatusBadge color={a.status === "answered" ? "green" : "orange"}>{tt(a.status)}</StatusBadge>
                <Button size="small" variant="transparent" disabled={isPending} onClick={() => close(a.id, { onError: (e) => toast.error(e.message) })}>
                  {tt("close")}
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : null}
      {materials.length ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {materials.map((m) => (
            <JytMaterialFace key={m.id} m={m}>
              <Button size="small" variant="secondary" className="mt-auto w-full" onClick={() => onAsk(m)}>
                {tt("ask")}
              </Button>
            </JytMaterialFace>
          ))}
        </div>
      ) : null}
    </div>
  )
}
