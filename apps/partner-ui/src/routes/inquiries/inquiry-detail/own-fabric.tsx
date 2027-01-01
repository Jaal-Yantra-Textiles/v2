import { Badge, Button, Heading, Input, Label, RadioGroup, Text, toast, usePrompt } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { FileUpload } from "../../../components/common/file-upload"
import { StackedFocusModal, useStackedModal } from "../../../components/modals"
import { type PartnerInquiryDetail, useOfferOwnFabric, useWithdrawOwnFabric } from "../../../hooks/api/partner-inquiries"
import { usePartnerUpload } from "../../../hooks/api/uploads"
import { smallPhoto } from "../../../lib/small-photo"

const MODAL = "own-fabric"
const PHOTOS = ["image/jpeg", "image/png", "image/webp", "image/heic"]
const COLOR = { pending: "orange", verified: "green", rejected: "red" } as const
const inr = (v: number) => `INR ${v.toLocaleString()}`

/** The maker offers a fabric of their own. JYT looks at it before the producer does, and the maker sees where it stands. */
export const OwnFabric = ({ detail }: { detail: PartnerInquiryDetail }) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const { inquiry, response } = detail
  const offer = response.fabric_offer ?? null
  const open = !!response.can_offer_fabric
  const { mutateAsync: withdraw, isPending } = useWithdrawOwnFabric(inquiry.id)
  if (!offer && !open) return null

  const takeBack = async () => {
    const ok = await prompt({
      title: t("partner.designs.ownFabric.takeBack"),
      description: t("partner.designs.ownFabric.takeBackText"),
      confirmText: t("partner.designs.ownFabric.takeBack"),
      cancelText: t("actions.cancel"),
    })
    if (!ok) return
    await withdraw().catch((e) => toast.error(e?.message ?? t("partner.designs.ownFabric.failed")))
  }

  return (
    <div className="flex flex-col gap-y-3" data-testid="own-fabric">
      <div>
        <Heading level="h3">{t("partner.designs.ownFabric.title")}</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.designs.ownFabric.hint")}
        </Text>
      </div>
      {offer ? (
        <div className="shadow-borders-base flex items-start gap-x-3 rounded-lg p-4">
          <img src={smallPhoto(offer.photo_urls[0], 480)} alt="" className="size-12 shrink-0 rounded-md object-cover" />
          <div className="flex min-w-0 flex-1 flex-col items-start gap-y-1">
            <Text size="small" weight="plus" className="break-words">
              {offer.name}
            </Text>
            <Text size="small" className="text-ui-fg-subtle">
              {t("partner.designs.ownFabric.facts", {
                price: inr(offer.price_per_metre),
                per: offer.metres_per_piece,
                available: offer.metres_available,
              })}
            </Text>
            <Badge size="2xsmall" color={offer.chosen ? "green" : COLOR[offer.status]}>
              {t(offer.chosen ? "partner.designs.ownFabric.chosen" : `partner.designs.ownFabric.${offer.status}`)}
            </Badge>
            {offer.status === "rejected" && offer.reason ? (
              <Text size="small" className="break-words">
                {offer.reason}
              </Text>
            ) : null}
            {offer.fixed && open ? (
              <Text size="small" className="text-ui-fg-subtle">
                {t("partner.designs.ownFabric.fixed")}
              </Text>
            ) : null}
          </div>
        </div>
      ) : null}
      {open ? (
        <div className="flex gap-x-2">
          <StackedFocusModal id={MODAL}>
            <StackedFocusModal.Trigger asChild>
              <Button size="small" variant="secondary" type="button">
                {t(offer ? "partner.designs.ownFabric.change" : "partner.designs.ownFabric.add")}
              </Button>
            </StackedFocusModal.Trigger>
            <StackedFocusModal.Content>
              <OfferForm detail={detail} />
            </StackedFocusModal.Content>
          </StackedFocusModal>
          {offer && !offer.fixed ? (
            <Button size="small" variant="transparent" type="button" isLoading={isPending} onClick={() => void takeBack()}>
              {t("partner.designs.ownFabric.takeBack")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

const OfferForm = ({ detail }: { detail: PartnerInquiryDetail }) => {
  const { t } = useTranslation()
  const { setIsOpen } = useStackedModal()
  const { inquiry, response } = detail
  const was = response.fabric_offer ?? null
  const fixed = !!was?.fixed
  const materials = inquiry.facets?.materials ?? []
  // Where the producer picks one of several, it takes the place of the pick.
  const asks = !inquiry.facets?.pick_one_fabric && materials.length > 1
  const [replaces, setReplaces] = useState(was?.replaces_option ?? 0)
  const [name, setName] = useState(was?.name ?? "")
  const [price, setPrice] = useState(String(was?.price_per_metre ?? ""))
  const [per, setPer] = useState(String(was?.metres_per_piece ?? materials[0]?.metres_per_piece ?? ""))
  const [have, setHave] = useState(String(was?.metres_available ?? ""))
  const [photos, setPhotos] = useState<string[]>(was?.photo_urls ?? [])
  const { mutateAsync: upload, isPending: uploading } = usePartnerUpload()
  const { mutateAsync: offer, isPending } = useOfferOwnFabric(inquiry.id)

  const metres = Math.round((Number(per) || 0) * Number(inquiry.facets?.quantity ?? 1) * 1000) / 1000
  const pay = Math.round(metres * (Number(price) || 0) * 100) / 100
  const ready = name.trim().length > 1 && Number(price) > 0 && Number(per) > 0 && Number(have) > 0 && photos.length > 0

  const send = async () => {
    try {
      await offer({
        name: name.trim(),
        price_per_metre: Number(price),
        metres_per_piece: Number(per),
        metres_available: Number(have),
        photo_urls: photos,
        ...(asks ? { replaces_option: replaces } : {}),
      })
      toast.success(t("partner.designs.ownFabric.sent"))
      setIsOpen(MODAL, false)
    } catch (e: any) {
      toast.error(e?.message ?? t("partner.designs.ownFabric.failed"))
    }
  }

  return (
    <>
      <StackedFocusModal.Header />
      <StackedFocusModal.Body className="flex flex-1 flex-col items-center overflow-y-auto">
        <div className="flex w-full max-w-[640px] flex-col gap-y-6 px-4 py-10">
          <div>
            <StackedFocusModal.Title asChild>
              <Heading>{t("partner.designs.ownFabric.title")}</Heading>
            </StackedFocusModal.Title>
            <StackedFocusModal.Description asChild>
              <Text size="small" className="text-ui-fg-subtle">
                {t(fixed ? "partner.designs.ownFabric.fixed" : "partner.designs.ownFabric.formHint")}
              </Text>
            </StackedFocusModal.Description>
          </div>
          {asks && !fixed ? (
            <div className="flex flex-col gap-y-2">
              <Label size="small" weight="plus">
                {t("partner.designs.ownFabric.insteadOf")}
              </Label>
              <RadioGroup value={String(replaces)} onValueChange={(v) => setReplaces(Number(v))}>
                {materials.map((m, i) => (
                  <div key={i} className="flex items-center gap-x-2">
                    <RadioGroup.Item value={String(i)} id={`instead-${i}`} />
                    <Label htmlFor={`instead-${i}`} size="small">
                      {m.name}
                    </Label>
                  </div>
                ))}
              </RadioGroup>
            </div>
          ) : null}
          <Field id="own-name" label={t("partner.designs.ownFabric.name")} value={name} onChange={setName} disabled={fixed} text />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field id="own-price" label={t("partner.designs.ownFabric.price")} value={price} onChange={setPrice} disabled={fixed} />
            <Field id="own-per" label={t("partner.designs.ownFabric.perPiece")} value={per} onChange={setPer} disabled={fixed} />
            <Field id="own-have" label={t("partner.designs.ownFabric.have")} value={have} onChange={setHave} />
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">
              {t("partner.designs.ownFabric.photos")}
            </Label>
            {photos.length ? (
              <div className="flex flex-wrap gap-2">
                {photos.map((url) => (
                  <button
                    key={url}
                    type="button"
                    aria-label={t("partner.designs.ownFabric.removePhoto")}
                    onClick={() => setPhotos((now) => now.filter((u) => u !== url))}
                    className="focus-visible:shadow-borders-focus rounded-md outline-none"
                  >
                    <img src={smallPhoto(url, 480)} alt="" className="size-20 rounded-md object-cover" />
                  </button>
                ))}
              </div>
            ) : null}
            {photos.length < 6 ? (
              <FileUpload
                label={uploading ? t("partner.designs.ownFabric.uploading") : t("partner.designs.ownFabric.addPhoto")}
                formats={PHOTOS}
                onUploaded={(files) => {
                  if (!files.length) return
                  upload(files.map((f) => f.file))
                    .then((r) => setPhotos((now) => [...now, ...r.files.map((f) => f.url)].slice(0, 6)))
                    .catch((e) => toast.error(e?.message ?? t("partner.designs.ownFabric.failed")))
                }}
              />
            ) : null}
          </div>
          {pay > 0 ? (
            <Text size="small" weight="plus">
              {t("partner.designs.ownFabric.youGet", { amount: inr(pay), metres })}
            </Text>
          ) : null}
        </div>
      </StackedFocusModal.Body>
      <StackedFocusModal.Footer>
        <div className="flex items-center justify-end gap-x-2">
          <StackedFocusModal.Close asChild>
            <Button size="small" variant="secondary" type="button">
              {t("actions.cancel")}
            </Button>
          </StackedFocusModal.Close>
          <Button size="small" type="button" disabled={!ready || uploading} isLoading={isPending} onClick={() => void send()}>
            {t("partner.designs.ownFabric.send")}
          </Button>
        </div>
      </StackedFocusModal.Footer>
    </>
  )
}

const Field = ({
  id,
  label,
  value,
  onChange,
  disabled,
  text,
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  disabled?: boolean
  text?: boolean
}) => (
  <div className="flex flex-col gap-y-1.5">
    <Label size="small" weight="plus" htmlFor={id}>
      {label}
    </Label>
    <Input id={id} type={text ? "text" : "number"} min={0} step="any" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
  </div>
)
