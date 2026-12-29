import { UIMatch, useNavigate, useParams } from "react-router-dom"
import { useState } from "react"
import {
  Container,
  Heading,
  Text,
  Badge,
  Table,
  toast,
  Button,
  Input,
  Prompt,
  Textarea,
} from "@medusajs/ui"
import { CheckCircleSolid, PencilSquare, Trash, XCircleSolid } from "@medusajs/icons"
import { Outlet } from "react-router-dom"
import {
  useDeletePaymentSubmission,
  usePaymentSubmission,
  useSubmitPaymentSubmission,
  useUpdatePaymentSubmissionItem,
  useUpdatePaymentSubmissionNotes,
  type PaymentSubmission,
} from "../../../hooks/api/payment-submissions"
import { describePaymentLine } from "../../../lib/payment-line-source"
import {
  describeRateBreakdown,
  readRateBreakdown,
} from "../../../../workflows/payment_submissions/lib/rate-breakdown-display"
import {
  paymentSubmissionStatusColor,
  paymentSubmissionStatusLabel,
} from "../../../lib/payment-submission-status"
import {
  PaymentLineLinks,
  RefLink,
} from "../../../components/payments/payment-line-links"
import { ApprovalCheckPanel } from "../_components/approval-check-panel"
import { SubmissionDocuments } from "../_components/submission-documents"

/**
 * ⚠️ `currency` is a real column that merely DEFAULTS to inr. Hardcoding ₹ told
 * a partner billing in another currency the wrong thing in the one place they
 * check what they are owed.
 */
const money = (amount: number | string, currency?: string | null) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: (currency || "inr").toUpperCase(),
    maximumFractionDigits: 2,
  }).format(Number(amount || 0))

/**
 * The sentence describing a payout, correctable at any status (#1611).
 *
 * ⚠️ Notes only. The money is the sum of the LINES, and every path that touches
 * a line re-runs the double-pay guards — `EditableLine` below is where an
 * amount is corrected. A note that contradicts its own line is a record that
 * misstates money, which is exactly what one production payout does today.
 */
const EditableNotes = ({
  submissionId,
  notes,
}: {
  submissionId: string
  notes: string | null
}) => {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(notes ?? "")
  const { mutateAsync, isPending } = useUpdatePaymentSubmissionNotes()

  const save = async () => {
    try {
      await mutateAsync({ id: submissionId, notes: value })
      toast.success("Note updated")
      setEditing(false)
    } catch (e: any) {
      toast.error(e?.message || "Could not update the note")
    }
  }

  return (
    <div className="flex flex-col gap-y-1">
      <div className="flex items-center justify-between">
        <Text size="small" className="text-ui-fg-subtle">
          Notes
        </Text>
        {!editing && (
          <Button
            size="small"
            variant="transparent"
            onClick={() => {
              // Re-seed from the record on every open, so an abandoned edit
              // cannot be silently re-submitted later.
              setValue(notes ?? "")
              setEditing(true)
            }}
          >
            <PencilSquare />
          </Button>
        )}
      </div>
      {editing ? (
        <div className="flex flex-col gap-y-2">
          <Textarea
            rows={4}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="What this payout is for, and how the amount was reached"
          />
          <div className="flex gap-2">
            <Button
              size="small"
              variant="secondary"
              onClick={() => setEditing(false)}
            >
              Cancel
            </Button>
            <Button size="small" isLoading={isPending} onClick={save}>
              Save
            </Button>
          </div>
        </div>
      ) : (
        <Text className={notes ? "" : "text-ui-fg-muted"}>
          {notes || "No note"}
        </Text>
      )}
    </div>
  )
}

/**
 * Inline correction of one line (#1604).
 *
 * `audit-partner-payout-quantity` reports the lines that need a human decision
 * and deliberately refuses to write them — "the correction is a payment
 * decision rather than a data repair". This is where that decision is made. It
 * edits the BREAKDOWN (units and rate) rather than the total, because a total
 * typed over a rate throws away the "9 × 850" that lets a partner check the
 * number instead of taking it on trust.
 */
const EditableLine = ({
  item,
  submissionId,
  currency,
  editable,
}: {
  item: any
  submissionId: string
  currency?: string | null
  editable: boolean
}) => {
  const [editing, setEditing] = useState(false)
  const [quantity, setQuantity] = useState(String(item.quantity ?? 1))
  const [unitAmount, setUnitAmount] = useState(
    item.unit_amount === null || item.unit_amount === undefined
      ? ""
      : String(item.unit_amount)
  )

  const { mutateAsync, isPending } = useUpdatePaymentSubmissionItem()

  const save = async () => {
    const payload: Record<string, number> = {}
    const q = Number(quantity)
    if (Number.isFinite(q) && q > 0 && q !== Number(item.quantity ?? 1)) {
      payload.quantity = q
    }
    const u = Number(unitAmount)
    if (Number.isFinite(u) && u > 0 && u !== Number(item.unit_amount ?? NaN)) {
      payload.unit_amount = u
    }
    if (!Object.keys(payload).length) {
      setEditing(false)
      return
    }

    try {
      await mutateAsync({ id: submissionId, item_id: item.id, ...payload })
      toast.success("Line updated")
      setEditing(false)
    } catch (e: any) {
      // The server owns the guards — a refusal here is the double-pay check or
      // the status contract talking, and its wording is the useful part.
      toast.error(e?.message || "Could not update the line")
    }
  }

  /**
   * What this line is for, by its own source_type — not "design" for
   * everything. A run- or inventory-order-sourced line used to render nowhere
   * at all; now it renders here and says what it is.
   */
  const source = describePaymentLine(item)

  /** The per-piece bands, when this line has more than one rate (#1596). */
  const bands = readRateBreakdown(item)

  return (
    <Table.Row>
      <Table.Cell>
        <Badge size="2xsmall" color={source.kind === "unknown" ? "orange" : "grey"}>
          {source.label}
        </Badge>
      </Table.Cell>
      <Table.Cell>{source.title}</Table.Cell>
      {/**
        * 🔴 Was a bare ULID in a monospace span. Every id a line names is now a
        * link to the thing itself — the design, the retail order, the inventory
        * order, and each run — so a payout can be checked against the work it
        * paid for instead of being taken on trust (#1622).
        */}
      <Table.Cell>
        <PaymentLineLinks item={item} />
      </Table.Cell>
      <Table.Cell>
        {editing ? (
          <Input
            size="small"
            className="w-20"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        ) : (
          Number(item.quantity ?? 1)
        )}
      </Table.Cell>
      <Table.Cell>
        {bands ? (
          /**
           * Per-piece prices (#1596). A mixed line's `unit_amount` is null by
           * design — an average would be a rate nobody agreed to — so without
           * the bands this cell said "typed total", which is exactly wrong:
           * the rates ARE recorded, they are simply more than one.
           *
           * ⚠️ Not editable here. Typing a single rate over a breakdown would
           * contradict the bands beside it; correcting a mixed line goes
           * through reject-and-replace like any other claimed run.
           */
          <Text size="small" className="text-ui-fg-subtle">
            {describeRateBreakdown(bands)}
          </Text>
        ) : editing ? (
          <Input
            size="small"
            className="w-28"
            value={unitAmount}
            placeholder="rate"
            onChange={(e) => setUnitAmount(e.target.value)}
          />
        ) : item.unit_amount === null || item.unit_amount === undefined ? (
          // A typed total has no rate behind it, and dividing the total back
          // out would invent one.
          <Text size="small" className="text-ui-fg-muted">
            typed total
          </Text>
        ) : (
          money(item.unit_amount, currency)
        )}
      </Table.Cell>
      <Table.Cell>{money(item.amount, currency)}</Table.Cell>
      <Table.Cell>
        {/* Whether the runs behind this money are known at all (#1565). */}
        <Badge
          size="2xsmall"
          color={
            item.run_provenance === "recorded"
              ? "green"
              : item.run_provenance === "no_run"
                ? "grey"
                : "orange"
          }
        >
          {item.run_provenance === "recorded"
            ? `${(item.production_run_ids || []).length} run(s)`
            : item.run_provenance === "no_run"
              ? "no run"
              : "not recorded"}
        </Badge>
      </Table.Cell>
      <Table.Cell>
        {editable &&
          (editing ? (
            <div className="flex gap-1">
              <Button
                size="small"
                variant="secondary"
                onClick={() => setEditing(false)}
              >
                Cancel
              </Button>
              <Button size="small" isLoading={isPending} onClick={save}>
                Save
              </Button>
            </div>
          ) : (
            <Button
              size="small"
              variant="transparent"
              onClick={() => setEditing(true)}
            >
              <PencilSquare />
            </Button>
          ))}
      </Table.Cell>
    </Table.Row>
  )
}

const PaymentSubmissionDetailPage = () => {
  const { id } = useParams()
  const navigate = useNavigate()

  const {
    payment_submission: submission,
    approval_check: approvalCheck,
    pay_hold: payHold,
    isPending: isLoading,
    isError,
    error,
  } = usePaymentSubmission(id!) as any

  // 🔴 Declared before the loading/error early-returns. A hook called
  // conditionally changes the hook order between renders and React throws.
  const [confirmDelete, setConfirmDelete] = useState(false)
  const submitDraft = useSubmitPaymentSubmission()
  const deleteDraft = useDeletePaymentSubmission()

  if (isLoading || !submission) {
    return (
      <div className="flex flex-col gap-y-4 p-4">
        <Text className="text-ui-fg-subtle">Loading...</Text>
      </div>
    )
  }

  if (isError) {
    throw error
  }

  const isReviewable =
    submission.status === "Pending" || submission.status === "Under_Review"
  /**
   * A Draft is machine-written and was, until #1604, a dead end: `review`
   * refuses anything that is not Pending or Under_Review, nothing converted it,
   * and nothing removed it. Seven piled up on production.
   */
  const isDraft = submission.status === "Draft"
  /** Lines are editable only while the money has not moved. */
  const linesEditable = isDraft || submission.status === "Pending"
  const items: any[] = submission.items || []
  /**
   * 🔴 One table over every line, not a filter per source type.
   *
   * The previous split kept only `design` and `task` buckets. `source_type`
   * has been `design | task | run | inventory_order` since #1614, so run- and
   * inventory-order-sourced lines matched NEITHER filter and rendered nowhere
   * at all — the total said ₹30,000 while the line explaining it was invisible.
   * Partitioning by source is what made a whole class of payout disappear, so
   * the fix is to stop partitioning: every line is shown, and the source is a
   * column rather than a reason to be excluded.
   */
  const documents: any[] = submission.documents || []

  return (
    <>
      <div className="flex flex-col gap-y-4">
        {/* Header */}
        <Container className="divide-y p-0">
          <div className="flex items-center justify-between px-6 py-4">
            <div className="flex items-center gap-3">
              <Heading>Submission {submission.id.slice(0, 8)}...</Heading>
              <Badge color={paymentSubmissionStatusColor(submission.status)}>
                {paymentSubmissionStatusLabel(submission.status)}
              </Badge>
            </div>
            {isDraft && (
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="small"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash className="mr-1" />
                  Delete draft
                </Button>
                <Button
                  size="small"
                  isLoading={submitDraft.isPending}
                  onClick={async () => {
                    try {
                      await submitDraft.mutateAsync({ id: submission.id })
                      toast.success("Submitted for review")
                    } catch (e: any) {
                      toast.error(e?.message || "Could not submit this draft")
                    }
                  }}
                >
                  <CheckCircleSolid className="mr-1" />
                  Submit for review
                </Button>
              </div>
            )}
            {isReviewable && (
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="small"
                  onClick={() => navigate("review?action=reject")}
                >
                  <XCircleSolid className="mr-1" />
                  Reject
                </Button>
                <Button
                  size="small"
                  onClick={() => navigate("review?action=approve")}
                >
                  <CheckCircleSolid className="mr-1" />
                  Approve
                </Button>
              </div>
            )}
          </div>

          {payHold ? (
            <div className="px-6 py-4">
              <Text size="small" className="text-ui-fg-subtle">
                {payHold}
              </Text>
            </div>
          ) : null}

          {/* Metadata Grid */}
          <div className="px-6 py-4">
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
              {/**
                * 🔴 The one field saying WHO is being paid used to render as a
                * bare ULID. It is a name and a link to the partner now; the id
                * survives underneath, because a partner that cannot be resolved
                * must still be identifiable (#1622).
                */}
              <div>
                <Text size="small" className="text-ui-fg-subtle">
                  Partner
                </Text>
                <RefLink
                  kind="partner"
                  refOrId={submission.partner || submission.partner_id}
                />
                <Text size="xsmall" className="text-ui-fg-muted font-mono">
                  {submission.partner_id}
                </Text>
              </div>
              <div>
                <Text size="small" className="text-ui-fg-subtle">
                  Total Amount
                </Text>
                <Text>
                  {submission.currency?.toUpperCase() || "INR"}{" "}
                  {Number(submission.total_amount).toLocaleString()}
                </Text>
              </div>
              <div>
                <Text size="small" className="text-ui-fg-subtle">
                  Submitted
                </Text>
                <Text>
                  {submission.submitted_at
                    ? new Date(submission.submitted_at).toLocaleString()
                    : "—"}
                </Text>
              </div>
              {submission.reviewed_at && (
                <div>
                  <Text size="small" className="text-ui-fg-subtle">
                    Reviewed
                  </Text>
                  <Text>
                    {new Date(submission.reviewed_at).toLocaleString()}
                  </Text>
                </div>
              )}
              {submission.reviewed_by && (
                <div>
                  <Text size="small" className="text-ui-fg-subtle">
                    Reviewed By
                  </Text>
                  <Text className="font-mono text-xs">
                    {submission.reviewed_by}
                  </Text>
                </div>
              )}
              {submission.rejection_reason && (
                <div>
                  <Text size="small" className="text-ui-fg-subtle">
                    Rejection Reason
                  </Text>
                  <Text className="text-ui-fg-error">
                    {submission.rejection_reason}
                  </Text>
                </div>
              )}
              {/**
                * 🔴 Editable, at any status (#1611). One payout on production
                * reads "Billed 7 x 1200 = 8400" against a line corrected to
                * ₹10,000 — the line was fixed through the guarded item route
                * and the sentence describing it could not follow. Rendering it
                * read-only is what preserved the error.
                */}
              <div className="col-span-2">
                <EditableNotes
                  submissionId={submission.id}
                  notes={submission.notes}
                />
              </div>
            </div>
          </div>
        </Container>

        {/* Stat Cards */}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Container className="p-4">
            <Text size="small" className="text-ui-fg-subtle">
              Total Amount
            </Text>
            <Heading>{money(submission.total_amount, submission.currency)}</Heading>
          </Container>
          <Container className="p-4">
            {/* Was "Designs" over items.length — which counted an inventory
                order as a design. It counts LINES; say so. */}
            <Text size="small" className="text-ui-fg-subtle">
              Lines
            </Text>
            <Heading>{items.length}</Heading>
          </Container>
          <Container className="p-4">
            <Text size="small" className="text-ui-fg-subtle">
              Currency
            </Text>
            <Heading>{(submission.currency || "inr").toUpperCase()}</Heading>
          </Container>
          <Container className="p-4">
            <Text size="small" className="text-ui-fg-subtle">
              Documents
            </Text>
            <Heading>{documents.length}</Heading>
          </Container>
        </div>

        {/* Claimed, allowed now and already paid, per inventory order (#1712) */}
        {approvalCheck && (
          <Container className="divide-y p-0">
            <div className="px-6 py-4">
              <Heading level="h2">Inventory order check</Heading>
            </div>
            <div className="px-6 py-4">
              <ApprovalCheckPanel
                check={approvalCheck}
                items={items}
                money={(amount) => money(amount, submission.currency)}
              />
            </div>
          </Container>
        )}

        {/* Payout lines — every source type, one table */}
        {items.length > 0 && (
          <Container className="p-0">
            <div className="border-b border-ui-border-base px-4 py-3">
              <Heading level="h3">Payout Lines</Heading>
            </div>
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.HeaderCell>Source</Table.HeaderCell>
                  <Table.HeaderCell>For</Table.HeaderCell>
                  <Table.HeaderCell>Links</Table.HeaderCell>
                  {/* The breakdown, so a partner reads "9 x 850" rather than a
                      bare total they have to take on trust (#1554). */}
                  <Table.HeaderCell>Units</Table.HeaderCell>
                  <Table.HeaderCell>Rate</Table.HeaderCell>
                  <Table.HeaderCell>Amount</Table.HeaderCell>
                  <Table.HeaderCell>Runs</Table.HeaderCell>
                  <Table.HeaderCell />
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {items.map((item: any) => (
                  <EditableLine
                    key={item.id}
                    item={item}
                    submissionId={submission.id}
                    currency={submission.currency}
                    editable={linesEditable}
                  />
                ))}
              </Table.Body>
            </Table>
          </Container>
        )}

        {items.length === 0 && (
          <Container className="p-6">
            <Text className="text-ui-fg-subtle text-center">
              No items in this submission
            </Text>
          </Container>
        )}

        {/* Documents — always rendered, and attachable at any status. The
            receipt proving a payout happened arrives after it is Paid. */}
        <SubmissionDocuments
          submissionId={submission.id}
          documents={documents}
        />
      </div>
      {/**
        * A Draft is machine-written, so removing one is routine — but it is
        * still a delete, and the route refuses anything that has been
        * submitted. Confirm rather than fire on a stray click.
        */}
      <Prompt open={confirmDelete} onOpenChange={setConfirmDelete}>
        <Prompt.Content>
          <Prompt.Header>
            <Prompt.Title>Delete this draft?</Prompt.Title>
            <Prompt.Description>
              Drafts are pre-filled automatically when a production run
              completes. Deleting this one releases the design and its runs so
              they can be billed again. Nothing that has been submitted,
              approved or paid can be deleted.
            </Prompt.Description>
          </Prompt.Header>
          <Prompt.Footer>
            <Prompt.Cancel>Cancel</Prompt.Cancel>
            <Prompt.Action
              onClick={async () => {
                try {
                  await deleteDraft.mutateAsync({ id: submission.id })
                  toast.success("Draft deleted")
                  navigate("/payment-submissions")
                } catch (e: any) {
                  toast.error(e?.message || "Could not delete this draft")
                }
              }}
            >
              Delete
            </Prompt.Action>
          </Prompt.Footer>
        </Prompt.Content>
      </Prompt>

      <Outlet />
    </>
  )
}

export const handle = {
  breadcrumb: (match: UIMatch<{ id: string }>) => {
    const { id } = match.params
    return `${id}`
  },
}

export default PaymentSubmissionDetailPage
