import { Button, Heading, Input, ProgressTabs, Text, Textarea, toast } from "@medusajs/ui"
import { ReactNode, useRef, useState } from "react"
import { useParams } from "react-router-dom"

import { FormSkeleton } from "../../../components/common/skeleton"
import { RouteFocusModal, useRouteModal } from "../../../components/modals"
import { usePartnerMediaUpload } from "../../../hooks/api/partner-media-upload"
import {
  IncomingJytMaterial,
  previewIncomingCount,
  useIncomingJytMaterials,
  useReceiveIncomingJytMaterial,
} from "../../../hooks/api/partner-jyt-materials"
import { incomingUnitLabel } from "./unit-label"

/**
 * #2990 — the maker counts JYT fabric in.
 *
 * JYT sent fabric to this maker's warehouse for a producer's design. The maker
 * says what arrived, how much of it cannot be used, and adds a photo. The
 * count puts the fabric in stock here (held for that design, never the maker's
 * own to sell) and lets the job start. No prices: the maker sees quantities.
 *
 * Three short steps, each with its own scroll, so the buttons never move.
 */
type Step = "count" | "photos" | "check"
const STEPS: Step[] = ["count", "photos", "check"]
const fmt = (n: number) => String(Math.round((Number(n) || 0) * 1000) / 1000)

export const IncomingMaterialReceive = () => (
  <RouteFocusModal>
    <ReceiveSteps />
  </RouteFocusModal>
)

const ReceiveSteps = () => {
  const { lineId = "" } = useParams()
  const { handleSuccess } = useRouteModal()
  const { incoming_materials, isPending } = useIncomingJytMaterials({ all: true })
  const line = incoming_materials.find((l) => l.id === lineId)
  const { mutateAsync, isPending: isSaving } = useReceiveIncomingJytMaterial(lineId)
  const { upload, isUploading } = usePartnerMediaUpload()
  const fileInput = useRef<HTMLInputElement>(null)

  const [step, setStep] = useState<Step>("count")
  // Empty until the maker types: a pre-filled "everything arrived" is how a short parcel gets waved through.
  const [counted, setCounted] = useState<string>("")
  const [damaged, setDamaged] = useState<string>("")
  const [photos, setPhotos] = useState<string[]>([])
  const [notes, setNotes] = useState("")

  const sent = Number(line?.quantity ?? 0)
  const countedN = Number(counted || 0)
  const damagedN = Number(damaged || 0)
  const unit = incomingUnitLabel(line?.unit ?? null)
  const preview = previewIncomingCount(sent, countedN, damagedN)
  const notOk = preview.short > 0

  const countProblem =
    counted.trim() === ""
      ? "Enter what you counted. Enter 0 if nothing arrived."
      : !(countedN >= 0)
      ? "The count cannot be less than 0."
      : damagedN < 0
      ? "Damaged cannot be less than 0."
      : damagedN > countedN
      ? "Damaged cannot be more than what you counted."
      : null
  const photoProblem = photos.length ? null : "Add at least one photo of the fabric as it arrived."
  const noteProblem = notOk && !notes.trim() ? "Say what is missing or what is wrong with it." : null

  const status = (s: Step): "not-started" | "in-progress" | "completed" =>
    STEPS.indexOf(s) < STEPS.indexOf(step) ? "completed" : s === step ? "in-progress" : "not-started"

  const go = (to: Step) => {
    const target = STEPS.indexOf(to)
    if (target > 0 && countProblem) return toast.error(countProblem)
    if (target > 1 && (photoProblem || noteProblem)) return toast.error((photoProblem ?? noteProblem) as string)
    setStep(to)
  }

  const onFiles = async (list: FileList | null) => {
    const files = Array.from(list ?? []).filter((f) => f.type.startsWith("image/"))
    if (!files.length) return
    try {
      const uploaded = await upload(files.slice(0, 10 - photos.length))
      setPhotos((p) => [...p, ...uploaded.map((u) => u.url)].slice(0, 10))
    } catch (e: any) {
      toast.error(e?.message ?? "The photo could not be uploaded. Try again.")
    } finally {
      if (fileInput.current) fileInput.current.value = ""
    }
  }

  const submit = async () => {
    const problem = countProblem ?? photoProblem ?? noteProblem
    if (problem) return toast.error(problem)
    await mutateAsync(
      { counted: countedN, damaged: damagedN || undefined, photos, notes: notes.trim() || undefined },
      {
        onSuccess: (out) => {
          toast.success(
            out.shortfall_quantity > 0
              ? `Counted in: ${fmt(out.accepted_quantity)} ${unit} accepted, ${fmt(out.shortfall_quantity)} ${unit} reported to JYT.`
              : `Counted in: ${fmt(out.accepted_quantity)} ${unit} is in your warehouse for this design.`
          )
          handleSuccess()
        },
        onError: (e) => toast.error(e.message),
      }
    )
  }

  const unavailable = !line ? "This delivery could not be found." : line.received_at ? "This fabric has already been counted in. Ask JYT if the count was wrong." : null

  return (
    <ProgressTabs value={step} onValueChange={(v) => go(v as Step)} className="flex h-full flex-col overflow-hidden">
      <RouteFocusModal.Header>
        <div className="-my-2 w-full border-l">
          <ProgressTabs.List className="flex w-full items-center justify-start">
            <ProgressTabs.Trigger status={status("count")} value="count" className="max-w-[200px] truncate">
              Count
            </ProgressTabs.Trigger>
            <ProgressTabs.Trigger status={status("photos")} value="photos" className="max-w-[200px] truncate">
              Photos
            </ProgressTabs.Trigger>
            <ProgressTabs.Trigger status={status("check")} value="check" className="max-w-[200px] truncate">
              Check
            </ProgressTabs.Trigger>
          </ProgressTabs.List>
        </div>
        <RouteFocusModal.Title asChild>
          <Heading className="sr-only">Count JYT fabric in</Heading>
        </RouteFocusModal.Title>
        <RouteFocusModal.Description className="sr-only">
          Say what arrived at your warehouse, what cannot be used, and add a photo
        </RouteFocusModal.Description>
      </RouteFocusModal.Header>

      <RouteFocusModal.Body className="flex flex-1 flex-col overflow-hidden">
        {isPending ? (
          <FormSkeleton fields={3} className="mx-auto max-w-[720px] px-6 py-6" />
        ) : unavailable ? (
          <div className="mx-auto w-full max-w-[720px] px-6 py-6">
            <Text size="small" className="text-ui-fg-subtle">{unavailable}</Text>
          </div>
        ) : (
          <>
            <StepPane value="count">
              <Summary line={line as IncomingJytMaterial} unit={unit} />
              <Field label={`How much arrived (${unit})`} hint={`JYT sent ${fmt(sent)} ${unit}. Count all of it, good or bad. Enter 0 if nothing came.`}>
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  aria-label={`How much arrived in ${unit}`}
                  className="w-[140px] text-right"
                  value={counted}
                  onChange={(e) => setCounted(e.target.value)}
                />
              </Field>
              <Field label={`Of that, how much is bad fabric (${unit})`} hint="Torn, stained, wrong colour, wrong cloth: anything you cannot cut. Leave empty if all of it is good.">
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  aria-label={`Bad fabric in ${unit}`}
                  className="w-[140px] text-right"
                  value={damaged}
                  onChange={(e) => setDamaged(e.target.value)}
                />
              </Field>
              {counted.trim() !== "" && !countProblem ? <CountResult preview={preview} unit={unit} /> : null}
              {counted.trim() !== "" && countProblem ? (
                <Text size="small" className="text-ui-fg-error">{countProblem}</Text>
              ) : null}
            </StepPane>

            <StepPane value="photos">
              <div>
                <Text size="small" weight="plus">Photos of the fabric as it arrived</Text>
                <Text size="small" className="text-ui-fg-subtle">
                  At least one. If something is short or bad, show it: JYT looks at these before it replaces or credits anything.
                </Text>
              </div>
              <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => onFiles(e.target.files)} />
              {photos.length ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {photos.map((url) => (
                    <div key={url} className="bg-ui-bg-subtle shadow-elevation-card-rest relative overflow-hidden rounded-lg">
                      <img src={url} alt="Fabric as it arrived" className="aspect-square w-full object-cover" />
                      <Button
                        size="small"
                        variant="secondary"
                        className="absolute right-1 top-1"
                        onClick={() => setPhotos((p) => p.filter((u) => u !== url))}
                      >
                        Remove
                      </Button>
                    </div>
                  ))}
                </div>
              ) : null}
              <div>
                <Button
                  size="small"
                  variant="secondary"
                  isLoading={isUploading}
                  disabled={photos.length >= 10}
                  onClick={() => fileInput.current?.click()}
                >
                  {photos.length ? "Add another photo" : "Add a photo"}
                </Button>
              </div>
              <Field
                label={notOk ? "What is missing or wrong (needed)" : "Notes (optional)"}
                hint={notOk ? "For example: the roll was 1 metre short, or 2 metres have a stain along the edge." : undefined}
              >
                <Textarea value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
              </Field>
            </StepPane>

            <StepPane value="check">
              <Summary line={line as IncomingJytMaterial} unit={unit} />
              <CountResult preview={preview} unit={unit} counted={countedN} damaged={damagedN} />
              <Text size="small" className="text-ui-fg-subtle">
                {photos.length} photo{photos.length === 1 ? "" : "s"} attached.{notes.trim() ? ` Note: ${notes.trim()}` : ""}
              </Text>
              <div className="bg-ui-bg-subtle rounded-lg px-4 py-3">
                <Text size="small" weight="plus">What happens when you confirm</Text>
                <Text size="small" className="text-ui-fg-subtle">
                  The good fabric goes into your warehouse, kept for this design. It stays JYT's fabric: it is not yours to
                  sell or use on other work. Your job for this design can start. You can count it in only once, so check
                  the numbers.
                </Text>
              </div>
            </StepPane>
          </>
        )}
      </RouteFocusModal.Body>

      <RouteFocusModal.Footer>
        <div className="flex items-center justify-end gap-x-2">
          <RouteFocusModal.Close asChild>
            <Button size="small" variant="secondary">Cancel</Button>
          </RouteFocusModal.Close>
          {step !== "count" ? (
            <Button size="small" variant="secondary" onClick={() => setStep(STEPS[STEPS.indexOf(step) - 1])}>
              Back
            </Button>
          ) : null}
          {step !== "check" ? (
            <Button size="small" disabled={isPending || !!unavailable} onClick={() => go(STEPS[STEPS.indexOf(step) + 1])}>
              Continue
            </Button>
          ) : (
            <Button size="small" isLoading={isSaving} disabled={isPending || !!unavailable || isUploading} onClick={submit}>
              Confirm count
            </Button>
          )}
        </div>
      </RouteFocusModal.Footer>
    </ProgressTabs>
  )
}

/** One step: it scrolls by itself, the header and the buttons stay put. */
const StepPane = ({ value, children }: { value: Step; children: ReactNode }) => (
  <ProgressTabs.Content value={value} className="flex-1 overflow-y-auto data-[state=inactive]:hidden" data-lenis-prevent>
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-y-5 px-6 py-6">{children}</div>
  </ProgressTabs.Content>
)

const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div className="flex flex-col gap-y-1.5">
    <Text size="small" weight="plus">{label}</Text>
    {hint ? <Text size="small" className="text-ui-fg-subtle">{hint}</Text> : null}
    {children}
  </div>
)

const Summary = ({ line, unit }: { line: IncomingJytMaterial; unit: string }) => (
  <div className="bg-ui-bg-subtle rounded-lg px-4 py-3">
    <Text size="small" weight="plus">{line.title ?? "Fabric from JYT"}</Text>
    <Text size="small" className="text-ui-fg-subtle">
      {fmt(line.quantity)} {unit} sent by JYT for the design {line.design.name ?? "(no name)"}.
    </Text>
  </div>
)

const CountResult = ({
  preview,
  unit,
  counted,
  damaged,
}: {
  preview: { accepted: number; short: number; extra: number }
  unit: string
  counted?: number
  damaged?: number
}) => (
  <div className="flex flex-col gap-y-1">
    {counted !== undefined ? (
      <Text size="small">
        You counted {fmt(counted)} {unit}
        {damaged ? `, ${fmt(damaged)} ${unit} of it bad` : ""}.
      </Text>
    ) : null}
    <Text size="small" weight="plus">
      {fmt(preview.accepted)} {unit} good fabric goes into your warehouse.
    </Text>
    {preview.short > 0 ? (
      <Text size="small" className="text-ui-fg-error">
        {fmt(preview.short)} {unit} short or bad. JYT is told, and it comes off what the designer pays.
      </Text>
    ) : null}
    {preview.extra > 0 ? (
      <Text size="small" className="text-ui-fg-subtle">
        That is {fmt(preview.extra)} {unit} more than JYT sent. Only what was sent is kept for this design; tell JYT about the rest in your note.
      </Text>
    ) : null}
  </div>
)
