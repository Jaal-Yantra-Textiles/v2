import { DocumentText, XMark } from "@medusajs/icons"
import { Button, Container, Heading, IconButton, Input, Label, Select, Text, Textarea, toast } from "@medusajs/ui"
import { useEffect, useRef, useState } from "react"
import { Link, useParams } from "react-router-dom"

import { TwoColumnPageSkeleton } from "../../../components/common/skeleton"
import { TwoColumnPage } from "../../../components/layout/pages"
import { useExtension } from "../../../providers/extension-provider"
import {
  useCreditPerson,
  useMakerProduct,
  useProductPeople,
  useUncreditPerson,
} from "../../../hooks/api/maker-products"
import { useArtisanProductDetail, useUpsertArtisanProductDetail } from "../../../hooks/api/products"
import { usePartnerPeople } from "../../../hooks/api/partner-admins"
import { usePartnerMediaUpload } from "../../../hooks/api/partner-media-upload"
import { useMe } from "../../../hooks/api/users"
import { ProductSpecSection } from "../product-detail/components/product-spec-section"

/**
 * One product you make, sold on another seller's store (#2732). You edit the
 * production details — people, maker story, spec, production photos. Changes
 * go live and the seller is told. Price, stock and the seller's photos are not
 * here.
 */
export const MadeByYouDetail = () => {
  const { getWidgets } = useExtension()
  const { id = "" } = useParams()
  const { product, isPending, isError, error } = useMakerProduct(id)
  if (isError) throw error

  if (isPending) return <TwoColumnPageSkeleton mainSections={4} sidebarSections={1} showMetadata={false} />
  if (!product) {
    return (
      <Container className="px-6 py-4">
        <Text size="small" className="text-ui-fg-subtle">This product is not one of yours to edit.</Text>
      </Container>
    )
  }

  return (
    <TwoColumnPage
      widgets={{
        before: getWidgets("made-by-you.details.before" as any),
        after: getWidgets("made-by-you.details.after" as any),
        sideBefore: getWidgets("made-by-you.details.side.before" as any),
        sideAfter: getWidgets("made-by-you.details.side.after" as any),
      }}
      data={product}
    >
      <TwoColumnPage.Main>
        <Container className="flex items-center gap-x-4 px-6 py-4">
          {product.thumbnail ? (
            <img src={product.thumbnail} alt="" className="h-14 w-14 shrink-0 rounded-md border object-cover" />
          ) : (
            <div className="bg-ui-bg-component h-14 w-14 shrink-0 rounded-md border" />
          )}
          <div className="flex min-w-0 flex-col gap-y-1">
            <Heading>{product.title}</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              {product.seller_name ? `Sold by ${product.seller_name}. ` : ""}What you add here shows on their store, and
              they are told when you change it.
            </Text>
          </div>
        </Container>
        <MakerStorySection productId={product.id} />
        <ProductSpecSection product={{ id: product.id } as any} />
        <ProductionPhotosSection productId={product.id} />
      </TwoColumnPage.Main>
      <TwoColumnPage.Sidebar>
        <PeopleSection productId={product.id} />
      </TwoColumnPage.Sidebar>
    </TwoColumnPage>
  )
}

const MakerStorySection = ({ productId }: { productId: string }) => {
  const { artisan_detail, isLoading } = useArtisanProductDetail(productId)
  const save = useUpsertArtisanProductDetail(productId)
  const [story, setStory] = useState("")
  const [leadDays, setLeadDays] = useState("")
  const [leadLabel, setLeadLabel] = useState("")

  useEffect(() => {
    setStory(artisan_detail?.maker_story ?? "")
    setLeadDays(artisan_detail?.lead_time_days != null ? String(artisan_detail.lead_time_days) : "")
    setLeadLabel(artisan_detail?.lead_time_label ?? "")
  }, [artisan_detail])

  const submit = () => {
    const days = leadDays.trim() === "" ? null : Number(leadDays)
    if (days != null && (!Number.isInteger(days) || days < 0)) {
      toast.error("Lead time must be a whole number of days")
      return
    }
    save.mutate(
      { maker_story: story.trim() || null, lead_time_days: days, lead_time_label: leadLabel.trim() || null } as any,
      { onSuccess: () => toast.success("Maker story saved"), onError: (e) => toast.error(e.message) }
    )
  }

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Maker story</Heading>
        <Text size="small" className="text-ui-fg-subtle">Who makes it, where, and how. Shown on the product page.</Text>
      </div>
      <div className="flex flex-col gap-y-4 px-6 py-4">
        <div className="flex flex-col gap-y-2">
          <Label size="small" weight="plus">Story</Label>
          <Textarea
            rows={5}
            value={story}
            disabled={isLoading}
            onChange={(e) => setStory(e.target.value)}
            placeholder="A family workshop in Murshidabad, weaving since 1976…"
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">Time to make (days)</Label>
            <Input type="number" min={0} value={leadDays} onChange={(e) => setLeadDays(e.target.value)} />
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">Shown as</Label>
            <Input value={leadLabel} onChange={(e) => setLeadLabel(e.target.value)} placeholder="Ships in 2–3 weeks" />
          </div>
        </div>
        <div className="flex justify-end">
          <Button size="small" onClick={submit} isLoading={save.isPending}>
            Save
          </Button>
        </div>
      </div>
    </Container>
  )
}

/** Files a maker may attach: photos of the work, and documents (certificates, care notes). */
const ACCEPT = "image/*,application/pdf,.pdf,.doc,.docx,.xls,.xlsx,.txt"
const isImage = (url: string) => /\.(jpe?g|png|webp|gif|avif|heic)(\?|$)/i.test(url)
const fileName = (url: string) => decodeURIComponent(url.split("?")[0].split("/").pop() || "Document")

const ProductionPhotosSection = ({ productId }: { productId: string }) => {
  const { artisan_detail } = useArtisanProductDetail(productId)
  const save = useUpsertArtisanProductDetail(productId)
  const { upload, isUploading } = usePartnerMediaUpload()
  const input = useRef<HTMLInputElement>(null)
  const files = artisan_detail?.production_photos ?? []

  const write = (next: string[], done: string) =>
    save.mutate({ production_photos: next } as any, {
      onSuccess: () => toast.success(done),
      onError: (e) => toast.error(e.message),
    })

  const onFiles = async (picked: FileList | null) => {
    if (!picked?.length) return
    try {
      const uploaded = await upload(Array.from(picked))
      const urls = uploaded.map((f) => f.url).filter(Boolean)
      write([...files, ...urls].slice(0, 24), urls.length === 1 ? "File added" : `${urls.length} files added`)
    } catch (e: any) {
      toast.error(e?.message ?? "Upload failed")
    } finally {
      if (input.current) input.current.value = ""
    }
  }

  return (
    <Container className="divide-y p-0">
      <div className="flex flex-col gap-y-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Heading level="h2">Production photos &amp; documents</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            The work in progress (the loom, the stitching, the dye vats) and papers such as certificates or care notes.
            Kept apart from the seller&apos;s product photos.
          </Text>
        </div>
        <Button
          size="small"
          variant="secondary"
          className="w-full sm:w-auto"
          isLoading={isUploading || save.isPending}
          onClick={() => input.current?.click()}
        >
          Add files
        </Button>
        <input ref={input} type="file" accept={ACCEPT} multiple hidden onChange={(e) => onFiles(e.target.files)} />
      </div>
      <div className="px-6 py-4">
        {!files.length ? (
          <Text size="small" className="text-ui-fg-muted">Nothing added yet.</Text>
        ) : (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {files.map((src) => (
              <div key={src} className="relative">
                <a href={src} target="_blank" rel="noreferrer" title={fileName(src)}>
                  {isImage(src) ? (
                    <img src={src} alt="Production" className="aspect-square w-full rounded-md border object-cover" />
                  ) : (
                    <div className="bg-ui-bg-component flex aspect-square w-full flex-col items-center justify-center gap-y-1 rounded-md border p-2">
                      <DocumentText className="text-ui-fg-subtle" />
                      <Text size="xsmall" className="text-ui-fg-subtle line-clamp-2 break-all text-center">
                        {fileName(src)}
                      </Text>
                    </div>
                  )}
                </a>
                <IconButton
                  size="2xsmall"
                  variant="transparent"
                  className="bg-ui-bg-base absolute right-1 top-1 shadow-elevation-card-rest"
                  onClick={() => write(files.filter((p) => p !== src), "Removed")}
                >
                  <XMark />
                </IconButton>
              </div>
            ))}
          </div>
        )}
      </div>
    </Container>
  )
}

const PeopleSection = ({ productId }: { productId: string }) => {
  const { user } = useMe()
  const { people: team } = usePartnerPeople(user?.partner_id)
  const { people, isLoading } = useProductPeople(productId)
  const credit = useCreditPerson(productId)
  const uncredit = useUncreditPerson(productId)
  const [pick, setPick] = useState("")

  const creditedIds = new Set(people.map((p) => p.id))
  const choices = (team || []).filter((p: any) => !creditedIds.has(p.id))
  const nameOf = (p: any) => p.name || [p.first_name, p.last_name].filter(Boolean).join(" ") || "Unnamed"

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">People who made it</Heading>
        <Text size="small" className="text-ui-fg-subtle">Credit the artisans from your team.</Text>
      </div>
      {isLoading ? (
        <div className="px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">Loading…</Text>
        </div>
      ) : !people.length ? (
        <div className="px-6 py-4">
          <Text size="small" className="text-ui-fg-muted">Nobody credited yet.</Text>
        </div>
      ) : (
        people.map((p) => (
          <div key={p.id} className="flex items-center justify-between px-6 py-3">
            <Text size="small">{p.name}</Text>
            {p.yours && (
              <IconButton
                size="small"
                variant="transparent"
                isLoading={uncredit.isPending && uncredit.variables === p.id}
                onClick={() =>
                  uncredit.mutate(p.id, {
                    onSuccess: () => toast.success(`${p.name} removed`),
                    onError: (e) => toast.error(e.message),
                  })
                }
              >
                <XMark />
              </IconButton>
            )}
          </div>
        ))
      )}
      {!(team || []).length ? (
        // Only people on the team can be credited. With nobody on it the
        // picker read "Everyone on your team is credited" over an empty list
        // (Woven Fabric Studio, 2026-12-07) and gave no way forward.
        <div className="flex flex-col gap-2 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <Text size="small" className="text-ui-fg-subtle">
            Add the artisans to your team first, then credit them here.
          </Text>
          <Button size="small" variant="secondary" asChild>
            <Link to="/settings/people/create">Add a person</Link>
          </Button>
        </div>
      ) : (
      <div className="flex flex-col gap-2 px-6 py-4 sm:flex-row">
        <div className="flex-1">
          <Select value={pick} onValueChange={setPick} disabled={!choices.length}>
            <Select.Trigger>
              <Select.Value placeholder={choices.length ? "Choose someone" : "Everyone on your team is already credited"} />
            </Select.Trigger>
            <Select.Content>
              {choices.map((p: any) => (
                <Select.Item key={p.id} value={p.id}>
                  {nameOf(p)}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
        </div>
        <Button
          size="small"
          variant="secondary"
          disabled={!pick}
          isLoading={credit.isPending}
          onClick={() =>
            credit.mutate(pick, {
              onSuccess: () => {
                setPick("")
                toast.success("Credited")
              },
              onError: (e) => toast.error(e.message),
            })
          }
        >
          Credit
        </Button>
      </div>
      )}
      {!!(team || []).length && (
        <div className="px-6 py-3">
          <Text size="small" className="text-ui-fg-muted">
            Someone missing? <Link to="/settings/people/create" className="text-ui-fg-interactive">Add them to your team</Link>.
          </Text>
        </div>
      )}
    </Container>
  )
}
