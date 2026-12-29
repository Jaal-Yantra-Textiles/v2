import { Button, Container, Heading, StatusBadge, Text, toast, usePrompt } from "@medusajs/ui"

import { AdminEnquiry, useRefundEnquiryDeposit } from "../../../hooks/api/quote-enquiries"
import { depositCanGoBack, depositNote, depositStatus } from "./deposit"
import { money } from "./status"

/** A buyer's request from a partner's shop (#2984): what they picked and their photos. */
export const RequestPieces = ({ enquiry: e }: { enquiry: AdminEnquiry }) => {
  const lines = e.lines ?? []
  const files = e.files ?? []
  if (!lines.length && !files.length) return null
  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Pieces and photos</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          What the buyer asked for.
        </Text>
      </div>
      {lines.map((l) => (
        <div key={l.id} className="flex items-start gap-x-4 px-6 py-4">
          <div className="bg-ui-bg-component size-12 shrink-0 overflow-hidden rounded-md">
            {l.thumbnail ? <img src={l.thumbnail} alt="" className="size-full object-cover" /> : null}
          </div>
          <div className="min-w-0 flex-1">
            <Text size="small" weight="plus">
              {l.title}
            </Text>
            <Text size="small" className="text-ui-fg-subtle">
              {l.options.map((o) => `${o.label}: ${o.value}`).join(" · ") || l.variant_title}
            </Text>
            {l.note ? (
              <Text size="small" className="whitespace-pre-wrap break-words">
                “{l.note}”
              </Text>
            ) : null}
          </div>
          <Text size="small" className="whitespace-nowrap">
            {l.quantity} pcs
          </Text>
        </div>
      ))}
      {files.length ? (
        <div className="flex flex-wrap gap-3 px-6 py-4">
          {files.map((f) => (
            <a key={f.url} href={f.url} target="_blank" rel="noreferrer noopener" title={f.name}>
              {f.type.startsWith("image/") ? (
                <img src={f.url} alt={f.name} className="border-ui-border-base size-20 rounded-md border object-cover" />
              ) : (
                <span className="txt-compact-small text-ui-fg-interactive hover:underline">{f.name}</span>
              )}
            </a>
          ))}
        </div>
      ) : null}
    </Container>
  )
}

export const DepositCard = ({ enquiry: e }: { enquiry: AdminEnquiry }) => {
  const prompt = usePrompt()
  const refund = useRefundEnquiryDeposit(e.id)
  const d = e.deposit
  if (!d) return null
  const st = depositStatus(d.status)
  const amount = money(d.amount, d.currency_code)

  const giveBack = async () => {
    const ok = await prompt({
      title: `Refund ${amount}?`,
      description: `${amount} goes back to ${e.for_customer_email ?? "the buyer"} the way they paid it, and an open request is closed. This is real money and cannot be undone.`,
      confirmText: "Refund the deposit",
      cancelText: "Cancel",
    })
    if (!ok) return
    refund.mutate(undefined, {
      onSuccess: () => toast.success(`${amount} refunded`),
      onError: (err) => toast.error(err.message),
    })
  }

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <Heading level="h2">Deposit</Heading>
        <StatusBadge color={st.color}>{st.label}</StatusBadge>
      </div>
      <div className="flex flex-col items-start gap-y-3 px-6 py-4">
        <Text size="large" weight="plus">
          {amount}
        </Text>
        <Text size="small" className="text-ui-fg-subtle">
          {depositNote(d)}
        </Text>
        {depositCanGoBack(d.status) ? (
          <Button size="small" variant="secondary" isLoading={refund.isPending} onClick={giveBack}>
            Refund the deposit
          </Button>
        ) : null}
      </div>
    </Container>
  )
}
