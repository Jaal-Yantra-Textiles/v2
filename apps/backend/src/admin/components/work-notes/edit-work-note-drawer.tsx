import { useEffect, useState } from "react"
import { Button, Drawer, Input, Label, Select, Text, Textarea, toast } from "@medusajs/ui"

import { useEntityGraph } from "../../hooks/api/graph"
import { useUpdateWorkNote, useWorkNote } from "../../hooks/api/work-notes"

const NO_BOX = "__none__"

/**
 * Edit a note on the Pending work board in place: its text, follow-up flag,
 * due date, box and link. Opened from the ✏️ on the note's row in the drawer.
 *
 * Saves through `POST /admin/work-notes/:ref` — the same route "Mark done" and
 * the assistant's close_work_note use — so the reference (N-12) never changes.
 * Clearing the due date sends `null`, which removes it.
 */
export const EditWorkNoteDrawer = ({
  noteId,
  open,
  onOpenChange,
}: {
  noteId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) => {
  const { data, isLoading, isError } = useWorkNote(open ? noteId : null)
  const note = data?.work_note
  const { graph } = useEntityGraph("queue", "pending-work")
  const boxes = (graph?.nodes ?? []).filter((n) => n.key !== "notes")

  const [body, setBody] = useState("")
  const [followUp, setFollowUp] = useState(false)
  const [due, setDue] = useState("")
  const [box, setBox] = useState(NO_BOX)
  const [href, setHref] = useState("")

  // Start from what is stored, each time the drawer opens on a note.
  useEffect(() => {
    if (!note) return
    setBody(note.body)
    setFollowUp(note.kind === "follow_up")
    setDue(note.due_at ? note.due_at.slice(0, 10) : "")
    setBox(note.node_key ?? NO_BOX)
    setHref(note.href ?? "")
  }, [note])

  const { mutateAsync, isPending } = useUpdateWorkNote(noteId)

  const save = async () => {
    if (!body.trim()) {
      toast.error("A note needs some text")
      return
    }
    try {
      const { work_note } = await mutateAsync({
        body: body.trim(),
        kind: followUp || due ? "follow_up" : "note",
        due_at: due || null,
        node_key: box === NO_BOX ? null : box,
        href: href.trim() || null,
      })
      toast.success(`${work_note.reference} updated`)
      onOpenChange(false)
    } catch (e: any) {
      toast.error(e?.message ?? "The note could not be saved")
    }
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>{note ? `Edit ${note.reference}` : "Edit note"}</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto p-6">
          {isLoading && <Text size="small" className="text-ui-fg-subtle">Loading…</Text>}
          {isError && <Text size="small">This note could not be loaded.</Text>}
          {note && (
            <>
              <div className="flex flex-col gap-y-2">
                <Label htmlFor="edit-work-note-body">Note</Label>
                <Textarea
                  id="edit-work-note-body"
                  className="min-h-[140px]"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="flex flex-col gap-y-2">
                  <Label htmlFor="edit-work-note-due">Due (optional)</Label>
                  <Input id="edit-work-note-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
                </div>
                <div className="flex flex-col gap-y-2">
                  <Label>Box (optional)</Label>
                  <Select value={box} onValueChange={setBox}>
                    <Select.Trigger>
                      <Select.Value placeholder="Not on a box" />
                    </Select.Trigger>
                    <Select.Content>
                      <Select.Item value={NO_BOX}>Not on a box</Select.Item>
                      {boxes.map((b) => (
                        <Select.Item key={b.key} value={b.key}>
                          {b.label}
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select>
                </div>
              </div>

              <div className="flex flex-col gap-y-2">
                <Label htmlFor="edit-work-note-href">Link to a record (optional)</Label>
                <Input
                  id="edit-work-note-href"
                  placeholder="/orders/order_01…"
                  value={href}
                  onChange={(e) => setHref(e.target.value)}
                />
              </div>

              <label className="flex items-center gap-x-2">
                <input type="checkbox" checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} />
                <Text size="small">This is a follow-up (a due date makes it one too)</Text>
              </label>
            </>
          )}
        </Drawer.Body>
        <Drawer.Footer>
          <Drawer.Close asChild>
            <Button size="small" variant="secondary">
              Cancel
            </Button>
          </Drawer.Close>
          <Button size="small" onClick={save} isLoading={isPending} disabled={!note}>
            Save changes
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}
