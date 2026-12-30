import { Button, Drawer, Input, Label, Select, Switch, Text, Textarea, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"

import { useSaveBriefQuestion } from "../../../../hooks/api/quote-briefs"
import { briefAnswerText } from "../../../../../lib/brief-answer-text"

/** Add a question to a brief, or change one the buyer already sees. */

const KINDS: { value: string; label: string }[] = [
  { value: "text", label: "Short text" },
  { value: "long_text", label: "Long text" },
  { value: "number", label: "Number" },
  { value: "choice", label: "Pick one" },
  { value: "multi_choice", label: "Pick several" },
  { value: "colours", label: "Colours" },
  { value: "date", label: "Date" },
  { value: "boolean", label: "Yes or no" },
  { value: "link", label: "Link" },
  { value: "file", label: "File upload" },
]


/** "new" adds a question; a question object changes it. */
export type QuestionTarget = "new" | Record<string, any>

const keyFrom = (label: string) =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40)

const EMPTY = { label: "", help: "", kind: "text", options: "", allow_custom: false, required: false, part: "", only_listed: false, must_add_up: false }

export const QuestionDrawer = ({
  briefId,
  target,
  parts,
  takenKeys,
  onClose,
}: {
  briefId: string
  parts: any[]
  target: QuestionTarget | null
  takenKeys: string[]
  onClose: () => void
}) => {
  const editing = target && target !== "new" ? target : null
  const save = useSaveBriefQuestion(briefId)
  const [f, setF] = useState(EMPTY)

  useEffect(() => {
    if (!target) return
    setF(
      editing
        ? {
            label: editing.label,
            help: editing.help ?? "",
            kind: editing.kind,
            options: (editing.options ?? []).join("\n"),
            allow_custom: !!editing.allow_custom,
            required: !!editing.required,
            part: editing.part_id ?? "",
            only_listed: !!editing.only_listed,
            must_add_up: !!editing.must_add_up,
          }
        : EMPTY
    )
  }, [target])

  const isChoice = f.kind === "choice" || f.kind === "multi_choice"
  const hasOptions = isChoice || f.kind === "colours"
  const options = f.options.split("\n").map((x) => x.trim()).filter(Boolean)
  const answered = editing ? briefAnswerText(editing as any) : null

  const submit = () => {
    const body: Record<string, unknown> = {
      label: f.label.trim(),
      help: f.help.trim() || null,
      kind: f.kind,
      required: f.required,
      options: hasOptions && options.length ? options : null,
      allow_custom: isChoice && f.allow_custom,
      part_id: f.part || null,
      only_listed: f.kind === "colours" && options.length > 0 && f.only_listed,
      must_add_up: f.kind === "colours" && !!f.part && f.must_add_up,
    }
    if (!editing) {
      // The key names the answer in the data; the page never shows it.
      const base = keyFrom(f.label) || "question"
      let key = base
      for (let n = 2; takenKeys.includes(key); n++) key = `${base}_${n}`
      body.key = key
    }
    save.mutate(
      { questionId: editing?.id, body },
      {
        onSuccess: () => {
          toast.success(editing ? "Question changed" : "Question added")
          onClose()
        },
        onError: (e) => toast.error(e.message),
      }
    )
  }

  return (
    <Drawer open={!!target} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>{editing ? "Change question" : "Add a question"}</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          <Text size="small" className="text-ui-fg-subtle">
            Same link. The buyer sees this on their next visit; nothing is sent.
          </Text>
          {answered && (
            <Text size="small" className="break-words">
              Already answered: {answered}. A change this answer does not fit is refused.
            </Text>
          )}
          <div className="flex flex-col gap-y-2">
            <Label htmlFor="q-label" size="small" weight="plus">
              Question
            </Label>
            <Input id="q-label" size="small" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} />
          </div>
          <div className="flex flex-col gap-y-2">
            <Label htmlFor="q-help" size="small" weight="plus">
              Help line (optional)
            </Label>
            <Input id="q-help" size="small" value={f.help} onChange={(e) => setF({ ...f, help: e.target.value })} />
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">
              Kind of answer
            </Label>
            <Select size="small" value={f.kind} onValueChange={(kind) => setF({ ...f, kind })}>
              <Select.Trigger aria-label="Kind of answer">
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                {KINDS.map((k) => (
                  <Select.Item key={k.value} value={k.value}>
                    {k.label}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
          </div>
          {parts.length > 0 && (
            <div className="flex flex-col gap-y-2">
              <Label size="small" weight="plus">
                Part
              </Label>
              <Select size="small" value={f.part || "none"} onValueChange={(p) => setF({ ...f, part: p === "none" ? "" : p })}>
                <Select.Trigger aria-label="Part">
                  <Select.Value />
                </Select.Trigger>
                <Select.Content>
                  <Select.Item value="none">The whole order</Select.Item>
                  {parts.map((p) => (
                    <Select.Item key={p.id} value={p.id}>
                      {p.title}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>
            </div>
          )}
          {hasOptions && (
            <div className="flex flex-col gap-y-2">
              <Label htmlFor="q-options" size="small" weight="plus">
                {isChoice ? "Choices, one per line" : "Preset colours, one per line (optional)"}
              </Label>
              <Textarea
                id="q-options"
                rows={5}
                value={f.options}
                placeholder={isChoice ? "Front\nBack" : "Deep maroon #6b1f2a\nUndyed"}
                onChange={(e) => setF({ ...f, options: e.target.value })}
              />
            </div>
          )}
          {isChoice && (
            <SwitchLine
              id="q-custom"
              label="Let the buyer add their own words"
              help="A note beside each pick, and an Other box"
              checked={f.allow_custom}
              onChange={(allow_custom) => setF({ ...f, allow_custom })}
            />
          )}
          {f.kind === "colours" && options.length > 0 && (
            <SwitchLine
              id="q-only-listed"
              label="Only these colours"
              help="The buyer cannot add a colour of their own"
              checked={f.only_listed}
              onChange={(only_listed) => setF({ ...f, only_listed })}
            />
          )}
          {f.kind === "colours" && f.part && (
            <SwitchLine
              id="q-add-up"
              label="Pieces must add up"
              help="To the number of pieces in this part"
              checked={f.must_add_up}
              onChange={(must_add_up) => setF({ ...f, must_add_up })}
            />
          )}
          <SwitchLine
            id="q-required"
            label="Must be answered"
            help="The brief cannot be sent without it"
            checked={f.required}
            onChange={(required) => setF({ ...f, required })}
          />
        </Drawer.Body>
        <Drawer.Footer>
          <Drawer.Close asChild>
            <Button variant="secondary" size="small">
              Cancel
            </Button>
          </Drawer.Close>
          <Button size="small" isLoading={save.isPending} disabled={!f.label.trim() || (isChoice && !options.length)} onClick={submit}>
            {editing ? "Save" : "Add question"}
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

const SwitchLine = ({
  id,
  label,
  help,
  checked,
  onChange,
}: {
  id: string
  label: string
  help: string
  checked: boolean
  onChange: (v: boolean) => void
}) => (
  <div className="flex items-start gap-x-3">
    <Switch className="shrink-0" id={id} checked={checked} onCheckedChange={onChange} />
    <div className="flex flex-col">
      <Label htmlFor={id} size="small" weight="plus">
        {label}
      </Label>
      <Text size="small" className="text-ui-fg-subtle">
        {help}
      </Text>
    </div>
  </div>
)
