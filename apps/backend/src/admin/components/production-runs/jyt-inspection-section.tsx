import { Badge, Button, Container, Drawer, Heading, Input, Label, RadioGroup, Text, Textarea, toast, usePrompt } from "@medusajs/ui"
import { useState } from "react"

import { useJobInspection, useRecordInspection } from "../../hooks/api/estimate-job-inspection"
import { sdk } from "../../lib/config"

const MAX_PHOTOS = 20
const inr = (v: number) => `₹${Number(v).toLocaleString("en-IN")}`
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })

/** The producer paid JYT to inspect these pieces: the report we owe them, and what we sent. */
export const JytInspectionSection = ({ jobId, runId }: { jobId: string | null; runId: string }) => {
  const { data } = useJobInspection(jobId)
  const [open, setOpen] = useState(false)
  const job = data?.estimate_job
  const inspection = job?.inspection
  if (!jobId || !inspection) return null
  const waiting = !!inspection.waiting_since

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between gap-x-4 px-6 py-4">
        <div>
          <div className="flex items-center gap-x-2">
            <Heading level="h2">JYT inspection</Heading>
            <Badge size="2xsmall" color={waiting ? "orange" : inspection.reports.length ? "green" : "grey"}>
              {waiting ? "Report due" : inspection.reports.length ? "Report sent" : "Maker is working"}
            </Badge>
          </div>
          <Text size="small" className="text-ui-fg-subtle">
            {inspection.price.amount > 0
              ? `${job?.producer.name ?? "The producer"} pays ${inr(inspection.price.amount)} for this, GST included. The maker sends the pieces to us.`
              : "Already paid for with the first pieces. The maker sends these to us."}
          </Text>
        </div>
        {waiting ? (
          <Button size="small" className="shrink-0" onClick={() => setOpen(true)}>
            Write the report
          </Button>
        ) : null}
      </div>
      {inspection.reports.map((r) => (
        <div key={r.id} className="flex flex-col gap-y-2 px-6 py-4">
          <div className="flex items-center gap-x-2">
            <Badge size="2xsmall" color={r.result === "passed" ? "green" : "red"}>
              {r.result === "passed" ? "Passed" : "Problem found"}
            </Badge>
            <Text size="small" className="text-ui-fg-subtle">
              {day(r.created_at)}
            </Text>
          </div>
          <Text size="small" className="whitespace-pre-line break-words">
            {r.notes}
          </Text>
          {r.measurements.length ? (
            <Text size="small" className="text-ui-fg-subtle">
              {r.measurements.map((m) => `${m.what}: ${m.found} ${m.unit}${m.asked != null ? ` (asked ${m.asked})` : ""}`).join(" · ")}
            </Text>
          ) : null}
          <Photos urls={r.photos} />
        </div>
      ))}
      {open ? <ReportDrawer jobId={jobId} runId={runId} onClose={() => setOpen(false)} /> : null}
    </Container>
  )
}

const Photos = ({ urls }: { urls: string[] }) => (
  <div className="flex flex-wrap gap-2">
    {urls.map((url, i) => (
      <a key={url} href={url} target="_blank" rel="noreferrer">
        <img src={url} alt={`Photo ${i + 1}`} className="shadow-borders-base size-14 rounded-md object-cover" />
      </a>
    ))}
  </div>
)

type Row = { what: string; asked: string; found: string }

const ReportDrawer = ({ jobId, runId, onClose }: { jobId: string; runId: string; onClose: () => void }) => {
  const prompt = usePrompt()
  const { mutateAsync, isPending } = useRecordInspection(jobId, runId)
  const [result, setResult] = useState<"passed" | "failed" | "">("")
  const [notes, setNotes] = useState("")
  const [photos, setPhotos] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)
  const [rows, setRows] = useState<Row[]>([{ what: "", asked: "", found: "" }])
  const edit = (i: number, change: Partial<Row>) => setRows((all) => all.map((r, n) => (n === i ? { ...r, ...change } : r)))
  const filled = rows.filter((r) => r.what.trim() || r.found || r.asked)
  const unfinished = filled.some((r) => !r.what.trim() || r.found === "")

  const pick = async (list: FileList | null) => {
    const files = Array.from(list ?? []).slice(0, MAX_PHOTOS - photos.length)
    if (!files.length) return
    setUploading(true)
    try {
      const { files: up } = await sdk.admin.upload.create({ files })
      setPhotos((all) => [...all, ...up.map((f: any) => f.url)])
    } catch (e: any) {
      toast.error(e?.message ?? "The photos were not uploaded")
    } finally {
      setUploading(false)
    }
  }

  const send = async () => {
    const ok = await prompt({
      title: "Send this report?",
      description: "The producer gets it now, on their portal and by WhatsApp. It cannot be changed afterwards.",
      confirmText: "Send the report",
      cancelText: "Not yet",
      variant: "confirmation",
    })
    if (!ok || !result) return
    try {
      await mutateAsync({
        result,
        notes: notes.trim(),
        photos,
        measurements: filled.map((r) => ({ what: r.what.trim(), asked: r.asked === "" ? null : Number(r.asked), found: Number(r.found), unit: "cm" })),
      })
      toast.success("Report sent to the producer")
      onClose()
    } catch (e: any) {
      toast.error(e?.message ?? "The report was not sent")
    }
  }

  return (
    <Drawer open onOpenChange={(o) => !o && !isPending && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>Inspection report</Drawer.Title>
          <Drawer.Description className="txt-small text-ui-fg-subtle">
            The producer reads this, then accepts the work or reports a problem. The report does not decide for them.
          </Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
          <RadioGroup value={result} onValueChange={(v) => setResult(v as "passed" | "failed")} aria-label="Result">
            <RadioGroup.ChoiceBox value="passed" label="Passed" description="The pieces are as asked." />
            <RadioGroup.ChoiceBox value="failed" label="Problem found" description="Something is not as asked. Say what in the note." />
          </RadioGroup>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="inspection-photos">
              {`Photos (${photos.length} of ${MAX_PHOTOS}, at least one)`}
            </Label>
            <Input
              id="inspection-photos"
              type="file"
              accept="image/*"
              multiple
              disabled={uploading || photos.length >= MAX_PHOTOS}
              onChange={(e) => void pick(e.target.files)}
            />
            <Photos urls={photos} />
            {photos.length ? (
              <Button size="small" variant="transparent" className="w-fit" onClick={() => setPhotos([])}>
                Remove all photos
              </Button>
            ) : null}
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">
              Measurements in cm (optional)
            </Label>
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-3 gap-2">
                <Input size="small" aria-label="What" placeholder="Chest" value={r.what} maxLength={100} onChange={(e) => edit(i, { what: e.target.value })} />
                <Input size="small" aria-label="Asked" placeholder="Asked" type="number" min={0} value={r.asked} onChange={(e) => edit(i, { asked: e.target.value })} />
                <Input size="small" aria-label="Found" placeholder="Found" type="number" min={0} value={r.found} onChange={(e) => edit(i, { found: e.target.value })} />
              </div>
            ))}
            {rows.length < 50 ? (
              <Button size="small" variant="secondary" className="w-fit" onClick={() => setRows([...rows, { what: "", asked: "", found: "" }])}>
                Add a measurement
              </Button>
            ) : null}
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="inspection-notes">
              Note to the producer
            </Label>
            <Textarea id="inspection-notes" rows={5} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </Drawer.Body>
        <Drawer.Footer>
          <Button size="small" variant="secondary" disabled={isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="small"
            isLoading={isPending}
            disabled={!result || notes.trim().length < 3 || !photos.length || uploading || unfinished}
            onClick={() => void send()}
          >
            Send the report
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

export default JytInspectionSection
