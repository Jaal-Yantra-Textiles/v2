import { useState } from "react"
import { useParams, UIMatch, Link, useNavigate } from "react-router-dom"
import {
  Container,
  Heading,
  Text,
  Badge,
  StatusBadge,
  Button,
  Input,
  Select,
  toast,
  usePrompt,
  Skeleton,
} from "@medusajs/ui"
import {
  CheckCircleSolid,
  XCircle,
  PencilSquare,
  SquareTwoStack,
  ShoppingBag,
  CurrencyDollar,
  HandTruck,
  Link as LinkIcon,
} from "@medusajs/icons"
import { ActionMenu } from "../../../components/common/action-menu"
import { TwoColumnPage } from "../../../components/pages/two-column-pages"
import { TwoColumnPageSkeleton } from "../../../components/table/skeleton"
import {
  useDesignOrder,
  useApproveDesign,
  useCancelDesignOrder,
  useSendDesignOrder,
  useConvertDesignOrder,
  useProduceDesignOrder,
  useGenerateShiprocketLabel,
  useAttachShiprocketAwb,
  useCancelShipment,
  useShiprocketRates,
} from "../../../hooks/api/design-orders"
import { usePartners } from "../../../hooks/api/partners"
import {
  PARTNER_STATUS_LABELS,
  getPartnerWorkStatus,
  getStatusBadgeColor,
} from "../../../lib/work-status"
import { DesignOrderProductionSection } from "../../../components/designs/design-order-production-section"
import { carrierName } from "../../../lib/carrier-name"

// ─── Status helpers ─────────────────────────────────────────────────────────

const getDesignStatusColor = (status: string): "green" | "blue" | "orange" | "grey" | "red" | "purple" => {
  switch (status) {
    case "Commerce_Ready": return "blue"
    case "Approved": return "green"
    case "In_Development": return "orange"
    case "Sample_Production": return "orange"
    case "Technical_Review": return "purple"
    case "Revision": case "Rejected": return "red"
    case "On_Hold": return "grey"
    default: return "grey"
  }
}

const getPaymentStatusColor = (status: string): "green" | "orange" | "red" | "grey" => {
  switch (status) {
    case "captured": case "partially_captured": return "green"
    case "awaiting": case "requires_action": return "orange"
    case "canceled": case "refunded": case "partially_refunded": return "red"
    default: return "grey"
  }
}

const getFulfillmentStatusColor = (status: string): "green" | "blue" | "orange" | "red" | "grey" => {
  switch (status) {
    case "delivered": return "green"
    case "shipped": case "fulfilled": return "blue"
    case "partially_fulfilled": case "partially_shipped": case "partially_delivered": return "orange"
    case "canceled": return "red"
    case "not_fulfilled": default: return "grey"
  }
}

const formatCurrency = (amount: number, currencyCode = "inr") => {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: currencyCode.toUpperCase(),
    minimumFractionDigits: 2,
  }).format(amount)
}

const formatDate = (date: string) => {
  return new Date(date).toLocaleDateString("en-IN", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

// ─── Header Section ─────────────────────────────────────────────────────────

const DesignOrderHeaderSection = ({ designOrder }: { designOrder: any }) => {
  const prompt = usePrompt()
  const { mutateAsync: approve, isPending: isApproving } = useApproveDesign(designOrder.design.id)
  const { mutateAsync: cancelOrder, isPending: isCanceling } = useCancelDesignOrder(designOrder.order?.id ?? "")

  const isApproved = designOrder.design.status === "Approved"
  const hasOrder = !!designOrder.order
  const isCanceled =
    !!designOrder.order?.canceled_at ||
    designOrder.order?.status === "canceled"

  const handleApprove = async () => {
    const confirmed = await prompt({
      title: "Approve design?",
      description: `This will create a product and variant for "${designOrder.design.name}" and mark it as Approved.`,
      confirmText: "Approve",
      cancelText: "Cancel",
    })
    if (!confirmed) return
    await approve(undefined, {
      onSuccess: () => toast.success(`"${designOrder.design.name}" approved`),
      onError: (e) => toast.error(e.message),
    })
  }

  const handleCancel = async () => {
    const confirmed = await prompt({
      title: "Cancel order?",
      description: `This will cancel order #${designOrder.order?.display_id}. This cannot be undone.`,
      confirmText: "Cancel order",
      cancelText: "Go back",
    })
    if (!confirmed) return
    await cancelOrder(undefined, {
      onSuccess: () => toast.success(`Order #${designOrder.order?.display_id} canceled`),
      onError: (e) => toast.error(e.message),
    })
  }

  const actionGroups = [
    {
      actions: [
        {
          label: "View Design",
          icon: <PencilSquare />,
          to: `/designs/${designOrder.design.id}`,
        },
        ...(hasOrder
          ? [{
              label: "View Order",
              icon: <ShoppingBag />,
              to: `/orders/${designOrder.order.id}`,
            }]
          : []),
        /*
          #1918 — change or detach the design on each ordered line.
          Only offered once the commission is an ORDER: before checkout the
          binding is a cart-level link that dies at payment, so there is
          nothing durable to re-point.
        */
        ...(hasOrder
          ? [{
              label: "Edit Items",
              icon: <SquareTwoStack />,
              to: `/design-orders/${designOrder.line_item_id}/edits`,
            }]
          : []),
        {
          label: isApproved ? "Already Approved" : isApproving ? "Approving..." : "Approve Design",
          icon: <CheckCircleSolid />,
          onClick: handleApprove,
          disabled: isApproved || isApproving,
        },
        ...(hasOrder && !isCanceled
          ? [{
              label: isCanceling ? "Canceling..." : "Cancel Order",
              icon: <XCircle />,
              onClick: handleCancel,
              disabled: isCanceling,
            }]
          : []),
      ],
    },
  ]

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <Heading level="h1">{designOrder.design.name}</Heading>
          {designOrder.design.description && (
            <Text size="small" className="text-ui-fg-subtle mt-1">
              {designOrder.design.description}
            </Text>
          )}
        </div>
        <ActionMenu groups={actionGroups} />
      </div>
      <div className="grid grid-cols-2 gap-4 px-6 py-4">
        <div>
          <Text size="xsmall" className="text-ui-fg-subtle mb-1">Design Status</Text>
          <StatusBadge color={getDesignStatusColor(designOrder.design.status)}>
            {designOrder.design.status?.replace(/_/g, " ")}
          </StatusBadge>
        </div>
        {designOrder.design.design_type && (
          <div>
            <Text size="xsmall" className="text-ui-fg-subtle mb-1">Type</Text>
            <Badge size="2xsmall" color="grey">{designOrder.design.design_type}</Badge>
          </div>
        )}
      </div>
    </Container>
  )
}

// ─── Line Items Section ─────────────────────────────────────────────────────

/**
 * One cart line. `price` is PER PIECE: a line of several pieces shows
 * "6 × price" under the title and the line total on the right, so the rows
 * add up to the Total below them.
 */
const LineItemRow = ({ title, price, quantity, currencyCode, confidence }: {
  title: string
  price: number
  quantity?: number | null
  currencyCode: string
  confidence?: string
}) => {
  const qty = Number(quantity) > 0 ? Number(quantity) : 1
  return (
  <div className="flex items-center justify-between px-6 py-3">
    <div className="flex items-center gap-x-2">
      <Text size="small" weight="plus">{title}</Text>
      {confidence && (
        <Badge
          size="2xsmall"
          color={
            confidence === "exact" ? "green" :
            confidence === "estimated" ? "orange" :
            confidence === "manual" ? "blue" : "red"
          }
        >
          {confidence}
        </Badge>
      )}
    </div>
    <div className="flex flex-col items-end">
      <Text size="small" weight="plus">
        {formatCurrency(Number(price) * qty, currencyCode)}
      </Text>
      {qty > 1 && (
        <Text size="xsmall" className="text-ui-fg-subtle">
          {qty} × {formatCurrency(price, currencyCode)}
        </Text>
      )}
    </div>
  </div>
  )
}

/**
 * #1946 — one line of the Items list, as the ORDER now has it.
 *
 * Carries the design underneath the title because that is the thing that
 * changes: after a re-point the title still says what was bought and only the
 * design says what is being made.
 */
const OrderItemRow = ({
  item,
  currencyCode,
}: {
  item: any
  currencyCode: string
}) => (
  <div className="flex items-center justify-between px-6 py-3">
    <div className="flex flex-col gap-y-1">
      <div className="flex items-center gap-x-2">
        <Text size="small" weight="plus">{item.title}</Text>
        {(item.ordered ?? 0) > 1 && (
          <Badge size="2xsmall" color="grey">×{item.ordered}</Badge>
        )}
      </div>
      <div className="flex items-center gap-x-2">
        {/*
          The design line is dropped when it would only repeat the title — a
          design order names its line after the design, so every unchanged row
          otherwise printed the same words twice.
        */}
        {item.design ? (
          item.design.name !== item.title && (
            <Link
              to={`/designs/${item.design.id}`}
              className="text-ui-fg-subtle hover:text-ui-fg-base txt-small"
            >
              {item.design.name || item.design.id}
            </Link>
          )
        ) : (
          <Text size="xsmall" className="text-ui-fg-muted">No design</Text>
        )}
        {/*
          Detached and changed are different facts and were reading as one:
          a line with no design showed "No design · Changed", which says the
          design moved rather than that it was taken off.
        */}
        {item.original_design_id && !item.design && (
          <Badge size="2xsmall" color="red">Detached</Badge>
        )}
        {item.design &&
          item.original_design_id &&
          item.original_design_id !== item.design.id && (
            <Badge size="2xsmall" color="orange">Changed</Badge>
          )}
      </div>
    </div>
    <Text size="small" weight="plus">
      {formatCurrency(item.unit_price ?? 0, currencyCode)}
    </Text>
  </div>
)

const LineItemSection = ({ designOrder }: { designOrder: any }) => {
  const navigate = useNavigate()
  const prompt = usePrompt()
  const { mutateAsync: sendToBuyer, isPending: isSending } = useSendDesignOrder(
    designOrder.line_item_id
  )
  const sends: Array<{ at: string; to: string }> = designOrder.buyer_sends || []
  const lastSend = sends[sends.length - 1]

  /**
   * Send this design order to its customer. Asks the server first what would
   * go and to whom (nothing is sent), shows that, and sends only on confirm.
   * A refusal — no customer attached, already paid, sent a moment ago — comes
   * back in plain words and is shown as it is.
   */
  const handleSend = async () => {
    try {
      const { design_order_send: p } = await sendToBuyer({ preview: true })
      const cur = String(p.currency_code || "").toUpperCase()
      const confirmed = await prompt({
        title: "Send to customer",
        description:
          `This emails ${p.to} the order: ${p.piece_count ?? p.items.length} piece(s), ` +
          `total ${p.total} ${cur}` +
          (p.deposit ? `, ${p.due_now} ${cur} due now` : "") +
          `, with the link to pay.`,
        confirmText: "Send",
        cancelText: "Cancel",
        variant: "confirmation",
      })
      if (!confirmed) return
      const { design_order_send: sent } = await sendToBuyer({})
      if (sent.email?.sent) toast.success(`Sent to ${sent.to}.`)
      else toast.error(sent.email?.reason || "The email could not be sent.")
    } catch (e: any) {
      toast.error(e?.message || "Could not send this design order.")
    }
  }
  const currencyCode = designOrder.currency_code || designOrder.order?.currency_code || "inr"
  const siblings = designOrder.sibling_items || []
  const totalPrice = designOrder.total_price ?? designOrder.price

  /**
   * #1946 — once the order exists, IT is the list of items.
   *
   * The cart-derived list below is what was commissioned: it cannot show a line
   * added by an order edit (there is no cart line to derive it from) and it
   * priced every line from the cart. Kept as the pre-checkout view, where it is
   * the only list there is.
   */
  const orderRows: any[] = designOrder.order_items?.items ?? []
  if (orderRows.length > 0) {
    const orderTotal = orderRows.reduce(
      (sum: number, r: any) => sum + (r.unit_price ?? 0) * (r.ordered ?? 1),
      0
    )
    return (
      <Container className="divide-y p-0">
        <div className="flex items-center justify-between px-6 py-4">
          <Heading level="h2">Items</Heading>
          <Badge size="2xsmall" color="grey">{orderRows.length}</Badge>
        </div>
        {orderRows.map((item: any) => (
          <OrderItemRow key={item.id} item={item} currencyCode={currencyCode} />
        ))}
        <div className="flex items-center justify-between px-6 py-3 bg-ui-bg-subtle">
          {/* "Items total", not "Total": the order's total also carries
              shipping and tax, and the two sat inches apart disagreeing. */}
          <Text size="small" weight="plus">Items total</Text>
          <Text size="small" weight="plus">{formatCurrency(orderTotal, currencyCode)}</Text>
        </div>
        <div className="grid grid-cols-2 gap-4 px-6 py-3">
          <div>
            <Text size="xsmall" className="text-ui-fg-subtle mb-1">Added</Text>
            <Text size="small">{designOrder.added_at ? formatDate(designOrder.added_at) : "—"}</Text>
          </div>
        </div>
      </Container>
    )
  }

  const cancellation = (designOrder as any).cancellation as
    | { cancelled_at: string; cancelled_reason: string | null }
    | null
    | undefined

  return (
    <Container className="divide-y p-0">
      {/*
        🔴 Said, not merely enacted. A cancel takes effect by withholding the
        checkout link, but if that is all a reader sees, a cancelled design
        order still looks like one nobody has paid yet — the exact
        indistinguishability the cancel exists to end (#2176 item 6).
      */}
      {cancellation ? (
        <div className="bg-ui-bg-subtle px-6 py-3">
          <div className="flex items-center gap-x-2">
            <Badge size="2xsmall" color="red">Cancelled</Badge>
            <Text size="small" className="text-ui-fg-subtle">
              {formatDate(cancellation.cancelled_at)}
            </Text>
          </div>
          {cancellation.cancelled_reason ? (
            <Text size="small" className="mt-1">
              {cancellation.cancelled_reason}
            </Text>
          ) : null}
        </div>
      ) : null}
      <div className="flex items-center justify-between px-6 py-4">
        <Heading level="h2">Items</Heading>
        <div className="flex items-center gap-x-2">
          <Badge size="2xsmall" color="grey">{1 + siblings.length}</Badge>
          {/*
            Only on the pre-checkout view. Once the order exists the branch
            above renders instead, and the reprice route answers 409 — an
            action that cannot succeed should not be offered. #1970 PR5
            Hidden once cancelled too: repricing something nobody can pay for
            is busywork, and the cancel route refuses a second cancel.
          */}
          {!cancellation ? (
          <Button
            size="small"
            variant="secondary"
            onClick={() => navigate("reprice")}
          >
            Reprice
          </Button>
          ) : null}
          {/* Same rule as Reprice: only while it is still an unpaid cart. */}
          {!cancellation ? (
          <Button
            size="small"
            variant="secondary"
            isLoading={isSending}
            onClick={handleSend}
          >
            Send to customer
          </Button>
          ) : null}
          {/*
            Beside Reprice and under the same rule: only on the pre-checkout
            view. Once the order exists the branch above renders instead and
            the cancel route answers 409 — cancel the ORDER there, not the
            cart. An action that cannot succeed should not be offered. #2176
          */}
          {!cancellation ? (
          <Button
            size="small"
            variant="secondary"
            onClick={() => navigate("cancel")}
          >
            Cancel
          </Button>
          ) : null}
        </div>
      </div>
      <LineItemRow
        title={designOrder.title || designOrder.design.name}
        price={designOrder.price}
        quantity={(designOrder as any).quantity}
        currencyCode={currencyCode}
        confidence={designOrder.metadata?.cost_confidence}
      />
      {siblings.map((item: any) => (
        <LineItemRow
          key={item.line_item_id}
          title={item.design.name}
          price={item.price}
          quantity={item.quantity}
          currencyCode={currencyCode}
          confidence={item.metadata?.cost_confidence}
        />
      ))}
      {(siblings.length > 0 || Number((designOrder as any).quantity) > 1) && (
        <div className="flex items-center justify-between px-6 py-3 bg-ui-bg-subtle">
          <Text size="small" weight="plus">Total</Text>
          <Text size="small" weight="plus">{formatCurrency(totalPrice, currencyCode)}</Text>
        </div>
      )}
      <div className="grid grid-cols-2 gap-4 px-6 py-3">
        <div>
          <Text size="xsmall" className="text-ui-fg-subtle mb-1">Added</Text>
          <Text size="small">{designOrder.added_at ? formatDate(designOrder.added_at) : "—"}</Text>
        </div>
        <div>
          <Text size="xsmall" className="text-ui-fg-subtle mb-1">Sent to customer</Text>
          <Text size="small">
            {lastSend ? `${formatDate(lastSend.at)} · ${lastSend.to}` : "Not sent from here yet"}
          </Text>
        </div>
      </div>
    </Container>
  )
}

// ─── Order Section ──────────────────────────────────────────────────────────

const OrderSection = ({
  designOrder,
  lineItemId,
}: {
  designOrder: any
  lineItemId: string
}) => {
  const order = designOrder.order
  /** Same stamp the line-items section reads — one source, two sections. */
  const cancellation = (designOrder as any).cancellation as
    | { cancelled_at: string; cancelled_reason: string | null }
    | null
    | undefined
  const prompt = usePrompt()
  const { mutateAsync: convert, isPending: isConverting } =
    useConvertDesignOrder(lineItemId)
  const { mutateAsync: genLabel, isPending: isLabeling } =
    useGenerateShiprocketLabel(order?.id ?? "")
  const { mutateAsync: attachAwb, isPending: isAttaching } =
    useAttachShiprocketAwb(order?.id ?? "")
  const { mutateAsync: cancelShipment, isPending: isCancellingShipment } =
    useCancelShipment(order?.id ?? "")
  const [labelUrl, setLabelUrl] = useState<string | null>(null)
  const [attachOpen, setAttachOpen] = useState(false)
  const [awbValue, setAwbValue] = useState("")
  const [courierOpen, setCourierOpen] = useState(false)
  const [selectedCarrier, setSelectedCarrier] = useState<string>("shiprocket")
  const [selectedCourierId, setSelectedCourierId] = useState<
    string | number | null
  >(null)
  // #826 S3a — produce (fan out per-design runs + collate into one work-order).
  const { mutateAsync: produce, isPending: isProducing } =
    useProduceDesignOrder(order?.id ?? "")
  const [produceOpen, setProduceOpen] = useState(false)
  const [selectedPartnerId, setSelectedPartnerId] = useState<string>("")
  const { partners = [] } = usePartners(
    { limit: 100 },
    { enabled: produceOpen } as any
  )

  const handleProduce = async () => {
    await produce(
      { partner_id: selectedPartnerId || undefined },
      {
        onSuccess: (res) => {
          const p = res.design_order_production
          toast.success(
            `Produced ${p.created} design${p.created === 1 ? "" : "s"} into one collated work-order`,
            {
              description: selectedPartnerId
                ? "Assigned to the partner — visible in their Design Orders."
                : "Assign a partner to make it visible in the partner portal.",
            }
          )
          setProduceOpen(false)
        },
        onError: (e) => toast.error(e.message),
      }
    )
  }
  const {
    data: ratesData,
    isLoading: isLoadingRates,
    error: ratesError,
  } = useShiprocketRates(
    order?.id ?? "",
    { carrier: selectedCarrier === "shiprocket" ? undefined : selectedCarrier },
    { enabled: courierOpen && !!order?.id }
  )

  const handleConvert = async (paymentMode: "prepaid" | "cod") => {
    const confirmed = await prompt({
      title: paymentMode === "cod" ? "Convert as COD order?" : "Convert to paid order?",
      description:
        paymentMode === "cod"
          ? "Creates a real order marked unpaid (cash on delivery). It can then be shipped."
          : "Creates a real order and marks it paid. It can then be shipped.",
      confirmText: "Convert",
      cancelText: "Cancel",
    })
    if (!confirmed) return
    await convert(
      { payment_mode: paymentMode },
      {
        onSuccess: (res) =>
          toast.success(
            `Order #${res.design_order_conversion.display_id ?? ""} created (${paymentMode})`
          ),
        onError: (e) => toast.error(e.message),
      }
    )
  }

  if (!order) {
    /**
     * 🔴 A CANCELLED design order must not offer "Convert to Paid Order".
     *
     * The line-items section already hides the checkout link and the reprice
     * action once cancelled, but this section kept both convert buttons live —
     * and converting is the most consequential of the three: it mints a REAL
     * order, at the cancelled order's price and currency, for something we
     * withdrew. On the order this was found on that price was in the wrong
     * currency, which is why it was cancelled in the first place.
     *
     * Shown rather than hidden, so the section still explains itself instead
     * of silently vanishing from the page.
     */
    if (cancellation) {
      return (
        <Container className="divide-y p-0">
          <div className="px-6 py-4">
            <Heading level="h2">Order</Heading>
          </div>
          <div className="px-6 py-4">
            <Badge size="2xsmall" color="grey">Cancelled</Badge>
            <Text size="small" className="text-ui-fg-subtle mt-2">
              This design order was cancelled
              {cancellation.cancelled_reason
                ? ` — ${cancellation.cancelled_reason}`
                : ""}
              . It cannot be converted into a paid order. Raise a new design
              order instead.
            </Text>
          </div>
        </Container>
      )
    }

    return (
      <Container className="divide-y p-0">
        <div className="px-6 py-4">
          <Heading level="h2">Order</Heading>
        </div>
        <div className="px-6 py-4">
          <Badge size="2xsmall" color="orange">Pending Checkout</Badge>
          <Text size="small" className="text-ui-fg-subtle mt-2 mb-4">
            The customer hasn't checked out. Convert this design order into a
            real order to fulfil and ship it.
          </Text>
          <div className="flex items-center gap-x-2">
            <Button
              variant="primary"
              size="small"
              isLoading={isConverting}
              onClick={() => handleConvert("prepaid")}
            >
              <CurrencyDollar className="w-4 h-4 mr-1" />
              Convert to Paid Order
            </Button>
            <Button
              variant="secondary"
              size="small"
              disabled={isConverting}
              onClick={() => handleConvert("cod")}
            >
              Convert as COD
            </Button>
          </div>
        </div>
      </Container>
    )
  }

  const isCanceled = !!order.canceled_at || order.status === "canceled"

  const handleGenerateLabel = async (preferredCourierId?: string | number) => {
    await genLabel(
      { carrier: selectedCarrier, ...(preferredCourierId != null ? { preferred_courier_id: preferredCourierId } : {}) },
      {
        onSuccess: (res) => {
          setLabelUrl(res.shiprocket_label?.label_url || null)
          toast.success(
            res.shiprocket_label?.awb
              ? `Label generated (AWB ${res.shiprocket_label.awb})`
              : "Shipment created"
          )
          setCourierOpen(false)
        },
        onError: (e) => toast.error(e.message),
      }
    )
  }

  const handleAttachAwb = async () => {
    const awb = awbValue.trim()
    if (!awb) return
    await attachAwb(awb, {
      onSuccess: (res) => {
        const state = res.shiprocket_awb?.synced_state
        toast.success(
          `AWB ${res.shiprocket_awb?.awb} attached${
            state && state !== "pending" ? ` (${state})` : ""
          }`
        )
        setAttachOpen(false)
        setAwbValue("")
      },
      onError: (e) => toast.error(e.message),
    })
  }

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <Heading level="h2">Order #{order.display_id}</Heading>
        <ActionMenu
          groups={[{
            actions: [
              {
                label: "View Order",
                icon: <ShoppingBag />,
                to: `/orders/${order.id}`,
              },
              ...(!isCanceled
                ? [
                    {
                      label: "Produce (collate to work-order)",
                      icon: <SquareTwoStack />,
                      onClick: () => setProduceOpen(true),
                      disabled: isProducing,
                    },
                    {
                      label: "Choose courier & generate label",
                      icon: <HandTruck />,
                      onClick: () => setCourierOpen(true),
                      disabled: isLabeling,
                    },
                    {
                      label: isLabeling ? "Generating…" : `Generate Label (auto · ${selectedCarrier})`,
                      icon: <HandTruck />,
                      onClick: () => handleGenerateLabel(),
                      disabled: isLabeling,
                    },
                    {
                      label: "Attach existing AWB",
                      icon: <LinkIcon />,
                      onClick: () => setAttachOpen(true),
                      disabled: isAttaching,
                    },
                  ]
                : []),
            ],
          }]}
        />
      </div>
      {produceOpen && (
        <div className="px-6 py-4 bg-ui-bg-subtle">
          <div className="flex items-center justify-between mb-2">
            <Text size="xsmall" className="text-ui-fg-subtle">
              Fan out one production run per design and collate them into ONE
              work-order. Pick a partner to assign the work (they'll see one
              order with all designs); leave blank to collate unassigned.
            </Text>
            <Button
              variant="transparent"
              size="small"
              onClick={() => setProduceOpen(false)}
            >
              Close
            </Button>
          </div>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Text size="xsmall" className="text-ui-fg-subtle mb-1">
                Partner (optional)
              </Text>
              <Select
                value={selectedPartnerId}
                onValueChange={setSelectedPartnerId}
              >
                <Select.Trigger>
                  <Select.Value placeholder="Unassigned" />
                </Select.Trigger>
                <Select.Content>
                  {partners.map((p: any) => (
                    <Select.Item key={p.id} value={p.id}>
                      {p.name}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>
            </div>
            <Button
              size="small"
              isLoading={isProducing}
              onClick={handleProduce}
            >
              Produce
            </Button>
          </div>
        </div>
      )}
      {courierOpen && (
        <div className="px-6 py-4 bg-ui-bg-subtle">
          <div className="flex items-center justify-between mb-2">
            <Text size="xsmall" className="text-ui-fg-subtle">
              Pick a courier (rate / ETA) then generate the label. Leave it to
              auto-assign with the menu's “Generate Label (auto)”.
            </Text>
            <Button
              variant="transparent"
              size="small"
              onClick={() => setCourierOpen(false)}
            >
              Close
            </Button>
          </div>
          <div className="mb-3">
            <Text size="xsmall" className="text-ui-fg-subtle mb-1">
              Carrier
            </Text>
            <Select value={selectedCarrier} onValueChange={setSelectedCarrier}>
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                <Select.Item value="shiprocket">Shiprocket</Select.Item>
                <Select.Item value="delhivery">Delhivery</Select.Item>
              </Select.Content>
            </Select>
          </div>
          {selectedCarrier === "shiprocket" && isLoadingRates && (
            <div className="flex flex-col gap-y-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          )}
          {selectedCarrier === "shiprocket" && ratesError && (
            <Text size="small" className="text-ui-fg-error">
              {(ratesError as any)?.message || "Couldn't load courier rates."}
            </Text>
          )}
          {selectedCarrier === "delhivery" && (
            <div className="flex flex-col gap-y-2">
              <Text size="small" className="text-ui-fg-subtle">
                Delhivery doesn't require a courier picker. Generate the label directly.
              </Text>
              <div className="flex items-center gap-x-2 pt-1">
                <Button
                  variant="primary"
                  size="small"
                  isLoading={isLabeling}
                  onClick={() => handleGenerateLabel()}
                >
                  Generate Label
                </Button>
              </div>
            </div>
          )}
          {selectedCarrier === "shiprocket" && !isLoadingRates && !ratesError && ratesData && (
            <div className="flex flex-col gap-y-2">
              {ratesData.rates.length === 0 && (
                <Text size="small" className="text-ui-fg-subtle">
                  No couriers available for this lane (
                  {ratesData.origin_pincode} → {ratesData.destination_pincode}).
                </Text>
              )}
              {ratesData.rates.map((rate) => {
                const id = rate.courier_id
                const isSelected = selectedCourierId === id
                return (
                  <button
                    key={String(id)}
                    type="button"
                    onClick={() => setSelectedCourierId(id ?? null)}
                    className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left transition-colors ${
                      isSelected
                        ? "border-ui-border-interactive bg-ui-bg-base"
                        : "border-ui-border-base bg-ui-bg-subtle hover:bg-ui-bg-base"
                    }`}
                  >
                    <div className="flex flex-col">
                      <div className="flex items-center gap-x-2">
                        <Text size="small" weight="plus">
                          {rate.courier_name || `Courier ${id}`}
                        </Text>
                        {rate.is_recommended && (
                          <Badge size="2xsmall" color="green">
                            Recommended
                          </Badge>
                        )}
                      </div>
                      {rate.estimated_days != null && (
                        <Text size="xsmall" className="text-ui-fg-subtle">
                          ~{rate.estimated_days} day
                          {rate.estimated_days === 1 ? "" : "s"}
                          {rate.cod_charges
                            ? ` · COD ₹${rate.cod_charges}`
                            : ""}
                        </Text>
                      )}
                    </div>
                    <Text size="small" weight="plus">
                      ₹{rate.amount}
                    </Text>
                  </button>
                )
              })}
              <div className="flex items-center gap-x-2 pt-1">
                <Button
                  variant="primary"
                  size="small"
                  isLoading={isLabeling}
                  disabled={selectedCourierId == null}
                  onClick={() =>
                    handleGenerateLabel(selectedCourierId ?? undefined)
                  }
                >
                  Generate Label with selected courier
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      {attachOpen && (
        <div className="px-6 py-4 bg-ui-bg-subtle">
          <Text size="xsmall" className="text-ui-fg-subtle mb-2">
            Link an AWB already shipped via Shiprocket. Its status is fetched and
            the order is synced to match — no new shipment is created.
          </Text>
          <div className="flex items-center gap-x-2">
            <Input
              placeholder="Shiprocket AWB"
              value={awbValue}
              onChange={(e) => setAwbValue(e.target.value)}
              disabled={isAttaching}
              autoFocus
            />
            <Button
              variant="primary"
              size="small"
              isLoading={isAttaching}
              disabled={!awbValue.trim()}
              onClick={handleAttachAwb}
            >
              Attach
            </Button>
            <Button
              variant="secondary"
              size="small"
              disabled={isAttaching}
              onClick={() => {
                setAttachOpen(false)
                setAwbValue("")
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
      {labelUrl && (
        <div className="px-6 py-3">
          <Button variant="secondary" size="small" asChild>
            <a href={labelUrl} target="_blank" rel="noreferrer">
              <HandTruck className="w-4 h-4 mr-1" />
              Open Shipping Label
            </a>
          </Button>
        </div>
      )}
      {order.tracking?.awb && (
        <div className="px-6 py-3">
          <div className="flex items-center gap-x-2 mb-2">
            <Text size="xsmall" className="text-ui-fg-subtle">Tracking</Text>
            {order.tracking.carrier && (
              <Badge size="2xsmall" color="grey">{carrierName(order.tracking.carrier)}</Badge>
            )}
            {order.tracking.current_status && (
              <Badge size="2xsmall" color="blue">{order.tracking.current_status}</Badge>
            )}
          </div>
          <div className="flex items-center gap-x-2">
            <Text size="small" weight="plus" className="font-mono">{order.tracking.awb}</Text>
            {order.tracking.tracking_url && (
              <Button variant="transparent" size="small" asChild>
                <a href={order.tracking.tracking_url} target="_blank" rel="noreferrer">
                  <HandTruck className="w-4 h-4 mr-1" />
                  Track shipment
                </a>
              </Button>
            )}
            {order.tracking.fulfillment_id && (
              <Button
                variant="transparent"
                size="small"
                isLoading={isCancellingShipment}
                onClick={async () => {
                  const ok = await prompt({
                    title: "Cancel this waybill?",
                    description: `AWB ${order.tracking.awb} will be cancelled with ${
                      order.tracking.carrier || "the carrier"
                    }. This cannot be undone, and the customer is emailed that their courier has changed. The order can then be re-labelled with another carrier.`,
                    confirmText: "Cancel waybill",
                    cancelText: "Keep it",
                  })
                  if (!ok) return
                  try {
                    const res = await cancelShipment({
                      fulfillmentId: order.tracking.fulfillment_id!,
                    })
                    toast.success(
                      `AWB ${res.cancelled_shipment.awb} cancelled${
                        res.cancelled_shipment.customer_notified
                          ? " — customer emailed"
                          : ""
                      }`
                    )
                    if (!res.cancelled_shipment.customer_notified) {
                      toast.warning(
                        "The customer was NOT emailed about the courier change — send them a note by hand."
                      )
                    }
                  } catch (e: any) {
                    toast.error(e?.message || "Could not cancel the waybill")
                  }
                }}
              >
                Cancel waybill
              </Button>
            )}
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-4 px-6 py-4">
        <div>
          <Text size="xsmall" className="text-ui-fg-subtle mb-1">Status</Text>
          <StatusBadge color={order.status === "completed" ? "green" : order.status === "canceled" ? "red" : "orange"}>
            {order.status}
          </StatusBadge>
        </div>
        {order.fulfillment_status && (
          <div>
            <Text size="xsmall" className="text-ui-fg-subtle mb-1">Fulfillment</Text>
            <StatusBadge color={getFulfillmentStatusColor(order.fulfillment_status)} className="text-nowrap">
              {order.fulfillment_status.replace(/_/g, " ")}
            </StatusBadge>
          </div>
        )}
        {getPartnerWorkStatus(order) && (
          <div>
            <Text size="xsmall" className="text-ui-fg-subtle mb-1">Work status</Text>
            <StatusBadge color={getStatusBadgeColor(getPartnerWorkStatus(order))} className="text-nowrap">
              {PARTNER_STATUS_LABELS[getPartnerWorkStatus(order)!] ?? getPartnerWorkStatus(order)}
            </StatusBadge>
          </div>
        )}
        {order.payment_status && (
          <div>
            <Text size="xsmall" className="text-ui-fg-subtle mb-1">Payment</Text>
            <Badge size="2xsmall" color={getPaymentStatusColor(order.payment_status)}>
              {order.payment_status.replace(/_/g, " ")}
            </Badge>
          </div>
        )}
        <div>
          <Text size="xsmall" className="text-ui-fg-subtle mb-1">Total</Text>
          <Text size="small" weight="plus">
            {formatCurrency(order.total, order.currency_code)}
          </Text>
        </div>
        <div>
          <Text size="xsmall" className="text-ui-fg-subtle mb-1">Created</Text>
          <Text size="small">{formatDate(order.created_at)}</Text>
        </div>
      </div>
    </Container>
  )
}

// ─── Customer Section ───────────────────────────────────────────────────────

/**
 * #1970 PR5 — the buyer can now be changed after the order exists.
 *
 * Until the attach route existed this panel was read-only: a design order
 * created without a buyer stayed buyer-less forever, because the customer was
 * fixed when the cart was created and nothing could mutate a cart from admin.
 *
 * The editing lives in a RouteDrawer at `./customer`, not inline here — the
 * platform's convention for editing an entity that already exists, and it
 * keeps this panel a display that reads correctly on a cold load.
 */
const CustomerSection = ({ designOrder }: { designOrder: any }) => {
  const customer = designOrder.customer
  const navigate = useNavigate()

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <Heading level="h2">Customer</Heading>
        <Button
          size="small"
          variant="secondary"
          onClick={() => navigate("customer")}
        >
          {customer ? "Edit" : "Attach"}
        </Button>
      </div>
      <div className="px-6 py-4">
        {customer ? (
          <div>
            <Text size="small" leading="compact" weight="plus">
              {customer.first_name} {customer.last_name}
            </Text>
            <Text size="small" leading="compact" className="text-ui-fg-subtle">
              {customer.email}
            </Text>
          </div>
        ) : (
          <Text size="small" leading="compact" className="text-ui-fg-subtle">
            No customer linked
          </Text>
        )}
      </div>
    </Container>
  )
}

// ─── Checkout Link Section ──────────────────────────────────────────────────

const CheckoutLinkSection = ({ designOrder }: { designOrder: any }) => {
  const checkoutUrl = designOrder.checkout_url

  if (!checkoutUrl) return null

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Checkout Link</Heading>
      </div>
      <div className="px-6 py-4">
        <Text size="xsmall" className="text-ui-fg-subtle mb-2 truncate block">
          {checkoutUrl}
        </Text>
        <Button
          variant="secondary"
          size="small"
          onClick={() => {
            navigator.clipboard.writeText(checkoutUrl)
            toast.success("Checkout link copied")
          }}
        >
          <SquareTwoStack className="w-4 h-4 mr-1" />
          Copy Checkout Link
        </Button>
      </div>
    </Container>
  )
}

// ─── Design Thumbnail Section ───────────────────────────────────────────────

const DesignThumbnailSection = ({ designOrder }: { designOrder: any }) => {
  if (!designOrder.design.thumbnail_url) return null

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Design Preview</Heading>
      </div>
      <div className="px-6 py-4">
        <img
          src={designOrder.design.thumbnail_url}
          alt={designOrder.design.name}
          className="w-full rounded-lg object-cover"
        />
      </div>
    </Container>
  )
}

// ─── Page ───────────────────────────────────────────────────────────────────

const DesignOrderDetailPage = () => {
  const { id } = useParams()
  const { designOrder, isLoading, isError, error } = useDesignOrder(id!)

  if (isLoading || !designOrder) {
    return <TwoColumnPageSkeleton mainSections={2} sidebarSections={3} />
  }

  if (isError) throw error

  /*
   * `hasOutlet` must be true or the nested `@customer` RouteDrawer never
   * mounts: the URL changes to /customer and the page renders unchanged,
   * which looks exactly like a dead button. #1970 PR5
   */
  return (
    <TwoColumnPage data={designOrder} hasOutlet showJSON showMetadata={false}>
      <TwoColumnPage.Main>
        <DesignOrderHeaderSection designOrder={designOrder} />
        <LineItemSection designOrder={designOrder} />
        <OrderSection designOrder={designOrder} lineItemId={id!} />
      </TwoColumnPage.Main>
      <TwoColumnPage.Sidebar>
        <CustomerSection designOrder={designOrder} />
        {/*
          Production sits beside the customer, not in the main column: on a
          commission the stages are something you GLANCE at while reading the
          order, not the body of the page. It is the compact variant, so this
          is the stage bar and the run's action menu only.
        */}
        <DesignOrderProductionSection designOrder={designOrder} />
        <CheckoutLinkSection designOrder={designOrder} />
        <DesignThumbnailSection designOrder={designOrder} />
      </TwoColumnPage.Sidebar>
    </TwoColumnPage>
  )
}

export default DesignOrderDetailPage

export const handle = {
  breadcrumb: (match: UIMatch<{ id: string }>) => {
    return match.params.id?.substring(0, 12) + "..."
  },
}
