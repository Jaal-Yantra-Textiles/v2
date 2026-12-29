import { Button, Heading, Input, Label, Text, Textarea, toast } from "@medusajs/ui"
import { useRef, useState } from "react"
import { useParams } from "react-router-dom"

import { FormSkeleton } from "../../../components/common/skeleton"
import { RouteDrawer, useRouteModal } from "../../../components/modals"
import { useUpdateCapabilitySample } from "../../../hooks/api/partner-capability-rates"
import {
  CapabilitySample,
  useCreatePartnerCapability,
  usePartnerCapabilities,
  useUploadCapabilityMedia,
} from "../../../hooks/api/partner-inquiries"

/**
 * Settings › Capabilities › add or edit a sample of work, in a right drawer
 * (`samples/create`, `samples/:sample_id/edit`). Was inline until #2925.
 */

const errMsg = (e: any) => e?.message || "Something went wrong"

const SampleForm = ({ sample }: { sample?: CapabilitySample }) => {
  const { handleSuccess } = useRouteModal()
  const create = useCreatePartnerCapability()
  const update = useUpdateCapabilitySample()
  const upload = useUploadCapabilityMedia()
  const fileRef = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const [d, setD] = useState({
    title: sample?.title ?? "",
    technique: sample?.technique ?? "",
    material: sample?.material ?? "",
    notes: sample?.notes ?? "",
  })
  const saving = create.isPending || update.isPending || upload.isPending
  const valid = !!d.title.trim()

  const set = (k: keyof typeof d) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setD({ ...d, [k]: e.target.value })

  const save = async () => {
    try {
      if (sample) {
        await update.mutateAsync({
          id: sample.id,
          title: d.title,
          technique: d.technique || null,
          material: d.material || null,
          notes: d.notes || null,
        })
        toast.success("Sample updated")
      } else {
        const media = files.length ? (await upload.mutateAsync(files)).media : []
        await create.mutateAsync({
          title: d.title,
          technique: d.technique || null,
          material: d.material || null,
          media_file_ids: media.map((m) => m.id),
        })
        toast.success("Sample added")
      }
      handleSuccess()
    } catch (e) {
      toast.error(sample ? "Could not save" : "Could not add the sample", { description: errMsg(e) })
    }
  }

  return (
    <form
      className="flex flex-1 flex-col overflow-hidden"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid && !saving) save()
      }}
    >
      <RouteDrawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
        {sample && (sample.media?.length ?? 0) > 0 && (
          <div className="flex flex-wrap gap-2">
            {sample.media!.map((m) => (
              <img key={m.id} src={m.url} alt="" className="h-16 w-16 rounded-md object-cover" />
            ))}
          </div>
        )}
        <div className="flex flex-col gap-y-1">
          <Label size="small">What it is</Label>
          <Input value={d.title} onChange={set("title")} placeholder="e.g. Kantha quilt, queen" />
        </div>
        <div className="flex flex-col gap-y-1">
          <Label size="small">Technique</Label>
          <Input value={d.technique} onChange={set("technique")} placeholder="e.g. kantha stitch" />
        </div>
        <div className="flex flex-col gap-y-1">
          <Label size="small">Material</Label>
          <Input value={d.material} onChange={set("material")} placeholder="e.g. cotton" />
        </div>
        {sample ? (
          <div className="flex flex-col gap-y-1">
            <Label size="small">Notes</Label>
            <Textarea value={d.notes} onChange={set("notes")} rows={3} />
          </div>
        ) : (
          <div className="flex items-center gap-x-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 10))}
            />
            <Button size="small" variant="secondary" type="button" onClick={() => fileRef.current?.click()}>
              Choose photos
            </Button>
            <Text size="xsmall" className="text-ui-fg-subtle">
              {files.length ? `${files.length} photo(s)` : "Up to 10 photos"}
            </Text>
          </div>
        )}
      </RouteDrawer.Body>
      <RouteDrawer.Footer>
        <div className="flex items-center justify-end gap-x-2">
          <RouteDrawer.Close asChild>
            <Button size="small" variant="secondary" type="button" disabled={saving}>Cancel</Button>
          </RouteDrawer.Close>
          <Button size="small" type="submit" disabled={!valid || saving} isLoading={saving}>
            {sample ? "Save" : "Add sample"}
          </Button>
        </div>
      </RouteDrawer.Footer>
    </form>
  )
}

export const CapabilitySampleDrawer = () => {
  const { sample_id } = useParams()
  const { samples, isPending, isError } = usePartnerCapabilities({ limit: 100 })
  const sample = sample_id ? samples.find((s) => s.id === sample_id) : undefined

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading>{sample_id ? "Edit sample" : "Add a sample"}</Heading>
        </RouteDrawer.Title>
        <RouteDrawer.Description className="sr-only">A photo of something you have made</RouteDrawer.Description>
      </RouteDrawer.Header>
      {isPending ? (
        <FormSkeleton />
      ) : isError || (sample_id && !sample) ? (
        <RouteDrawer.Body>
          <Text size="small">Could not load this sample.</Text>
        </RouteDrawer.Body>
      ) : (
        <SampleForm sample={sample} />
      )}
    </RouteDrawer>
  )
}

export const Component = CapabilitySampleDrawer
