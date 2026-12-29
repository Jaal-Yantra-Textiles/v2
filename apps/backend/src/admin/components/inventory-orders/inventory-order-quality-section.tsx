import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Badge,
  Button,
  Container,
  Drawer,
  Heading,
  Input,
  Label,
  Select,
  Text,
  Textarea,
  Tooltip,
  toast,
} from "@medusajs/ui";

import { AdminInventoryOrder } from "../../hooks/api/inventory-orders";
import {
  ActionState,
  AdminQualityCheck,
  REFUND_METHODS,
  useProducerPurchase,
  useRecordPurchaseBillRefund,
  useRecordQualityCheck,
  useReplaceProducerPurchase,
  useReplacementSupplierMaterials,
  useReplacementSuppliers,
  useReturnProducerPurchaseMoney,
} from "../../hooks/api/producer-purchases";
import ProductMediaModal from "../media/product-media-modal";

/**
 * #2732 S1c — a producer partner bought this order through us. We hold their
 * money until the goods pass OUR check; this is where that check is recorded
 * and where a failure is dealt with:
 *
 * - pass → the supplier can bill;
 * - fail + partial credit → the supplier bills less, the producer gets it back;
 * - fail + replace → buy again from ANOTHER supplier with the same money
 *   (at most 2 tries, never dearer), or give the money back.
 *
 * Every rule is the server's. Buttons come from `actions.*` (the same asserts
 * the write routes run) and a closed one shows the server's reason.
 * Renders nothing for an order we buy ourselves.
 */

const money = (amount: number | null | undefined, currency?: string | null) => {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: (currency || "INR").toUpperCase(),
      maximumFractionDigits: 2,
    }).format(Number(amount ?? 0));
  } catch {
    return `${amount}`;
  }
};

const when = (s: string) =>
  new Date(s).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const checkLabel = (c: AdminQualityCheck | null) => {
  if (!c) return { text: "Not checked", color: "orange" as const };
  if (c.result === "passed") return { text: "Passed", color: "green" as const };
  if (c.outcome === "partial_credit") return { text: "Failed: partial credit", color: "red" as const };
  return { text: "Failed: replace", color: "red" as const };
};

const CREDIT_REASONS: Record<string, string> = {
  partial_credit: "Partial credit",
  replacements_exhausted: "Replacements failed, money back",
  returned_to_producer: "Not replaced, money back",
  replacement_cheaper: "Replacement was cheaper",
  purchase_cancelled: "Purchase cancelled before payment",
};

/** A button that, when the server says no, says why instead of disappearing. */
const ActionButton = ({
  state,
  children,
  onClick,
  variant = "secondary",
}: {
  state: ActionState;
  children: React.ReactNode;
  onClick: () => void;
  variant?: "primary" | "secondary" | "danger";
}) => {
  const btn = (
    <Button size="small" variant={variant} disabled={!state.allowed} onClick={onClick}>
      {children}
    </Button>
  );
  return state.allowed || !state.reason ? btn : <Tooltip content={state.reason}>{btn}</Tooltip>;
};

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="grid grid-cols-2 items-center px-6 py-3">
    <Text size="small" leading="compact" weight="plus" className="text-ui-fg-subtle">
      {label}
    </Text>
    <div className="text-ui-fg-subtle">{children}</div>
  </div>
);

const orderLink = (id: string) => (
  <Link to={`/orders/inventory/${id}`} className="text-ui-fg-interactive hover:underline">
    <Text size="small" leading="compact">{id}</Text>
  </Link>
);

// ─── Record a check ──────────────────────────────────────────────────────────

type Decision = "passed" | "replace" | "partial_credit";

const RecordCheckDrawer = ({
  orderId,
  budget,
  currency,
  tryNumber,
  maxTries,
  open,
  onOpenChange,
}: {
  orderId: string;
  budget: number;
  currency: string;
  tryNumber: number;
  maxTries: number;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const record = useRecordQualityCheck(orderId);
  const [decision, setDecision] = useState<Decision>("passed");
  const [credit, setCredit] = useState("");
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);

  useEffect(() => {
    if (!open) {
      setDecision("passed");
      setCredit("");
      setNotes("");
      setPhotos([]);
    }
  }, [open]);

  const creditNum = Number(credit);
  const lastTry = decision === "replace" && tryNumber >= maxTries;
  const invalid =
    (decision !== "passed" && !notes.trim()) ||
    (decision === "partial_credit" && (!(creditNum > 0) || creditNum >= budget));

  const submit = async () => {
    try {
      await record.mutateAsync(
        decision === "passed"
          ? { result: "passed", notes: notes.trim() || undefined, photos: photos.length ? photos : undefined }
          : {
              result: "failed",
              outcome: decision,
              credit_amount: decision === "partial_credit" ? creditNum : undefined,
              notes: notes.trim(),
              photos: photos.length ? photos : undefined,
            },
      );
      toast.success(decision === "passed" ? "Passed. The supplier can now bill." : "Check recorded");
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>Record quality check</Drawer.Title>
          <Drawer.Description>
            The supplier is paid only after a pass. A decision cannot be edited; a new check replaces it.
          </Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          <div className="flex flex-col gap-y-2">
            <Label size="small">Result</Label>
            <Select value={decision} onValueChange={(v) => setDecision(v as Decision)}>
              <Select.Trigger><Select.Value /></Select.Trigger>
              <Select.Content>
                <Select.Item value="passed">Passed: the supplier can be paid in full</Select.Item>
                <Select.Item value="replace">Failed: send back and replace</Select.Item>
                <Select.Item value="partial_credit">Failed: keep it, with a partial credit</Select.Item>
              </Select.Content>
            </Select>
          </div>

          {decision === "partial_credit" && (
            <div className="flex flex-col gap-y-2">
              <Label size="small">Credit to the producer</Label>
              <Input type="number" min={0} step="0.01" value={credit} onChange={(e) => setCredit(e.target.value)} />
              <Text size="xsmall" className="text-ui-fg-subtle">
                Comes off the supplier's pay and is owed back to the producer. Must be less than {money(budget, currency)}.
              </Text>
            </div>
          )}

          {decision === "replace" && (
            <Text size="small" className={lastTry ? "text-ui-fg-error" : "text-ui-fg-subtle"}>
              {lastTry
                ? `This is already replacement ${tryNumber} of ${maxTries}. Failing it gives the whole ${money(budget, currency)} back to the producer; no more replacements.`
                : "The received goods leave the producer's stock (they go back to the weaver). Next you choose another supplier to buy from with the same money, or give the money back."}
            </Text>
          )}

          <div className="flex flex-col gap-y-2">
            <Label size="small">{decision === "passed" ? "Notes (optional)" : "What failed"}</Label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={decision === "passed" ? "" : "The producer and the supplier both read this"}
            />
          </div>

          <div className="flex flex-col gap-y-2">
            <div className="flex items-center justify-between">
              <Label size="small">Photos</Label>
              {/* The media library picker used elsewhere: choose existing photos or upload new ones. */}
              <ProductMediaModal
                initialUrls={photos}
                onSave={setPhotos}
                trigger={
                  <Button size="small" variant="secondary" type="button">
                    {photos.length ? "Change photos" : "Choose photos"}
                  </Button>
                }
              />
            </div>
            {photos.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {photos.map((url) => (
                  <img key={url} src={url} alt="" className="h-16 w-16 rounded-md object-cover" />
                ))}
              </div>
            ) : (
              <Text size="xsmall" className="text-ui-fg-subtle">
                Optional. The producer and the supplier see these with your notes.
              </Text>
            )}
          </div>
        </Drawer.Body>
        <Drawer.Footer>
          <Drawer.Close asChild>
            <Button size="small" variant="secondary">Cancel</Button>
          </Drawer.Close>
          <Button size="small" onClick={submit} isLoading={record.isPending} disabled={invalid}>
            Save check
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  );
};

// ─── Buy a replacement ───────────────────────────────────────────────────────

type DraftLine = { from_title: string | null; inventory_item_id: string; quantity: string; price: string };

const ReplaceDrawer = ({
  orderId,
  budget,
  currency,
  tryNumber,
  maxTries,
  lines,
  open,
  onOpenChange,
}: {
  orderId: string;
  budget: number;
  currency: string;
  tryNumber: number;
  maxTries: number;
  lines: Array<{ title: string | null; quantity: number; price: number }>;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const replace = useReplaceProducerPurchase(orderId);
  const { suppliers, isLoading: loadingSuppliers } = useReplacementSuppliers(orderId, open);
  const [supplierId, setSupplierId] = useState<string | null>(null);
  const { materials, isLoading: loadingMaterials } = useReplacementSupplierMaterials(orderId, supplierId);
  const [draft, setDraft] = useState<DraftLine[]>([]);
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (open) {
      setSupplierId(null);
      setNotes("");
      setDraft(lines.map((l) => ({ from_title: l.title, inventory_item_id: "", quantity: String(l.quantity), price: String(l.price) })));
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = useMemo(
    () => Math.round(draft.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.price) || 0), 0) * 100) / 100,
    [draft],
  );
  const over = total > budget + 0.005;
  const complete = !!supplierId && draft.length > 0 && draft.every((l) => l.inventory_item_id && Number(l.quantity) > 0 && Number(l.price) >= 0);

  const setLine = (i: number, patch: Partial<DraftLine>) =>
    setDraft((d) => d.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const submit = async () => {
    try {
      const res = await replace.mutateAsync({
        supplier_partner_id: supplierId!,
        order_lines: draft.map((l) => ({
          inventory_item_id: l.inventory_item_id,
          quantity: Number(l.quantity),
          price: Number(l.price),
        })),
        notes: notes.trim() || undefined,
      });
      toast.success(
        res.replacement.sent_to_supplier
          ? "Replacement bought and sent to the supplier"
          : "Replacement bought. It could not be sent yet; send it from its page.",
      );
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>Buy a replacement ({tryNumber + 1} of {maxTries})</Drawer.Title>
          <Drawer.Description>
            Paid from the producer's money already on the bill: no new payment. It goes to the new supplier at once
            and may cost at most {money(budget, currency)}. Anything cheaper goes back to the producer.
          </Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          <div className="flex flex-col gap-y-2">
            <Label size="small">Supplier</Label>
            <Select
              value={supplierId ?? undefined}
              onValueChange={(v) => {
                setSupplierId(v);
                setDraft((d) => d.map((l) => ({ ...l, inventory_item_id: "" })));
              }}
              disabled={loadingSuppliers}
            >
              <Select.Trigger><Select.Value placeholder={loadingSuppliers ? "Loading…" : "Choose a supplier"} /></Select.Trigger>
              <Select.Content>
                {suppliers.map((s) => (
                  <Select.Item key={s.id} value={s.id}>{s.name}</Select.Item>
                ))}
              </Select.Content>
            </Select>
            <Text size="xsmall" className="text-ui-fg-subtle">
              Suppliers whose goods already failed for this purchase are not offered.
            </Text>
          </div>

          {draft.map((l, i) => (
            <div key={i} className="flex flex-col gap-y-2 rounded-md border border-ui-border-base p-3">
              <Text size="small" weight="plus">Instead of: {l.from_title ?? "line " + (i + 1)}</Text>
              <Select
                value={l.inventory_item_id || undefined}
                onValueChange={(v) => setLine(i, { inventory_item_id: v })}
                disabled={!supplierId || loadingMaterials}
              >
                <Select.Trigger>
                  <Select.Value placeholder={!supplierId ? "Choose a supplier first" : loadingMaterials ? "Loading…" : "Material"} />
                </Select.Trigger>
                <Select.Content>
                  {materials.map((m) => (
                    <Select.Item key={m.id} value={m.id}>
                      {m.title}{m.color ? ` · ${m.color}` : ""}{m.unit ? ` (${m.unit})` : ""}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>
              {supplierId && !loadingMaterials && materials.length === 0 && (
                <Text size="xsmall" className="text-ui-fg-error">This supplier has no materials in stock to choose from.</Text>
              )}
              <div className="grid grid-cols-2 gap-2">
                <div className="flex flex-col gap-y-1">
                  <Label size="xsmall">Quantity</Label>
                  <Input type="number" min={0} step="0.01" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} />
                </div>
                <div className="flex flex-col gap-y-1">
                  <Label size="xsmall">Price per unit</Label>
                  <Input type="number" min={0} step="0.01" value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} />
                </div>
              </div>
            </div>
          ))}

          <div className="flex items-center justify-between">
            <Text size="small" weight="plus">Replacement total</Text>
            <Text size="small" weight="plus" className={over ? "text-ui-fg-error" : undefined}>
              {money(total, currency)} of {money(budget, currency)}
            </Text>
          </div>
          {over && (
            <Text size="xsmall" className="text-ui-fg-error">
              More than the producer paid. Find a cheaper supplier, or give the money back instead.
            </Text>
          )}
          {!over && total > 0 && total < budget && (
            <Text size="xsmall" className="text-ui-fg-subtle">
              {money(budget - total, currency)} will be owed back to the producer.
            </Text>
          )}

          <div className="flex flex-col gap-y-2">
            <Label size="small">Note to the supplier (optional)</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </Drawer.Body>
        <Drawer.Footer>
          <Drawer.Close asChild>
            <Button size="small" variant="secondary">Cancel</Button>
          </Drawer.Close>
          <Button size="small" onClick={submit} isLoading={replace.isPending} disabled={!complete || over}>
            Buy and send
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  );
};

// ─── Give the money back ─────────────────────────────────────────────────────

const ReturnMoneyDrawer = ({
  orderId,
  budget,
  currency,
  open,
  onOpenChange,
}: {
  orderId: string;
  budget: number;
  currency: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const ret = useReturnProducerPurchaseMoney(orderId);
  const [notes, setNotes] = useState("");
  useEffect(() => {
    if (!open) setNotes("");
  }, [open]);

  const submit = async () => {
    try {
      await ret.mutateAsync({ notes: notes.trim() });
      toast.success("Credited on the bill. Send the money, then record the refund.");
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>Give the money back</Drawer.Title>
          <Drawer.Description>
            No replacement. {money(budget, currency)} comes off the producer's bill and is owed back to them. Nothing
            is sent from here: send it (PayU refund, bank, UPI), then record the refund on the bill.
          </Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-2">
          <Label size="small">Why it is not being replaced</Label>
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="The producer reads this" />
        </Drawer.Body>
        <Drawer.Footer>
          <Drawer.Close asChild>
            <Button size="small" variant="secondary">Cancel</Button>
          </Drawer.Close>
          <Button size="small" variant="danger" onClick={submit} isLoading={ret.isPending} disabled={!notes.trim()}>
            Give money back
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  );
};

// ─── Record a refund ─────────────────────────────────────────────────────────

const RecordRefundDrawer = ({
  billId,
  refundDue,
  currency,
  open,
  onOpenChange,
}: {
  billId: string;
  refundDue: number;
  currency: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const refund = useRecordPurchaseBillRefund(billId);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<string>("upi");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (open) {
      setAmount(String(refundDue));
      setMethod("upi");
      setReference("");
      setNotes("");
    }
  }, [open, refundDue]);

  const n = Number(amount);
  const invalid = !(n > 0) || n > refundDue + 0.005;

  const submit = async () => {
    try {
      await refund.mutateAsync({ amount: n, method, reference: reference.trim() || undefined, notes: notes.trim() || undefined });
      toast.success("Refund recorded");
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>Record a refund</Drawer.Title>
          <Drawer.Description>
            Only for money ALREADY sent to the producer. This records it; it does not send anything. Up to{" "}
            {money(refundDue, currency)} is due back.
          </Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4">
          <div className="flex flex-col gap-y-2">
            <Label size="small">Amount sent</Label>
            <Input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
            {n > refundDue + 0.005 && (
              <Text size="xsmall" className="text-ui-fg-error">Only {money(refundDue, currency)} is due back.</Text>
            )}
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small">How it was sent</Label>
            <Select value={method} onValueChange={setMethod}>
              <Select.Trigger><Select.Value /></Select.Trigger>
              <Select.Content>
                {REFUND_METHODS.map((m) => (
                  <Select.Item key={m.value} value={m.value}>{m.label}</Select.Item>
                ))}
              </Select.Content>
            </Select>
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small">Reference (UTR, PayU refund id…)</Label>
            <Input value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small">Notes (optional)</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </Drawer.Body>
        <Drawer.Footer>
          <Drawer.Close asChild>
            <Button size="small" variant="secondary">Cancel</Button>
          </Drawer.Close>
          <Button size="small" onClick={submit} isLoading={refund.isPending} disabled={invalid}>
            Record refund
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  );
};

// ─── The section ─────────────────────────────────────────────────────────────

export const InventoryOrderQualitySection = ({ inventoryOrder }: { inventoryOrder: AdminInventoryOrder }) => {
  const { purchase, isLoading } = useProducerPurchase(inventoryOrder.id);
  const [panel, setPanel] = useState<null | "check" | "replace" | "return" | "refund">(null);
  const close = (o: boolean) => !o && setPanel(null);

  if (isLoading || !purchase || !purchase.is_producer_purchase) return null;

  const p = purchase;
  const cur = p.currency_code;
  const latest = p.latest_check;
  const badge = checkLabel(latest);
  const replacedFrom = p.chain.length > 1 ? p.chain[p.chain.length - 2] : null;
  const bill = p.bill;
  const needsRemedy = latest?.result === "failed" && latest.outcome === "replace" && !p.replaced_by;

  return (
    <>
      <Container className="divide-y p-0">
        <div className="flex items-center justify-between px-6 py-4">
          <div className="flex items-center gap-x-2">
            <Heading level="h2">Quality check</Heading>
            <Badge size="2xsmall" color={badge.color}>{badge.text}</Badge>
          </div>
          <ActionButton state={p.actions.record_check} onClick={() => setPanel("check")}>
            Record check
          </ActionButton>
        </div>

        <Row label="Producer (buyer)"><Text size="small" leading="compact">{p.buyer.name ?? p.buyer.id}</Text></Row>
        <Row label="Supplier"><Text size="small" leading="compact">{p.supplier?.name ?? "—"}</Text></Row>
        {p.try_number > 0 && (
          <Row label="Replacement">
            <div className="flex flex-col">
              <Text size="small" leading="compact">{p.try_number} of {p.max_tries}</Text>
              {replacedFrom && (
                <Text size="xsmall" className="text-ui-fg-subtle">Replaces {orderLink(replacedFrom.id)}</Text>
              )}
            </div>
          </Row>
        )}
        {p.replaced_by && <Row label="Replaced by">{orderLink(p.replaced_by)}</Row>}

        {latest && (
          <div className="flex flex-col gap-y-2 px-6 py-4">
            <Text size="small" leading="compact" weight="plus">Latest check · {when(latest.created_at)}</Text>
            {latest.credit_amount != null && (
              <Text size="small" className="text-ui-fg-subtle">Credit: {money(latest.credit_amount, cur)}</Text>
            )}
            {latest.notes && <Text size="small" className="text-ui-fg-subtle">{latest.notes}</Text>}
            {p.goods_out && p.goods_out.removed.length > 0 && (
              <Text size="small" className="text-ui-fg-subtle">
                Taken out of the producer's stock:{" "}
                {p.goods_out.removed
                  .map((r) => {
                    const line = p.lines.find((l) => l.inventory_item_id === r.inventory_item_id);
                    return `${r.quantity} × ${line?.title ?? r.inventory_item_id}`;
                  })
                  .join(", ")}{" "}
                (the goods go back to the weaver)
              </Text>
            )}
            {latest.photos.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {latest.photos.map((url) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer">
                    <img src={url} alt="" className="h-16 w-16 rounded-md object-cover" />
                  </a>
                ))}
              </div>
            )}
          </div>
        )}

        {needsRemedy && (
          <div className="flex flex-col gap-y-3 px-6 py-4">
            <Text size="small" className="text-ui-fg-subtle">
              These goods failed. Buy them again from another supplier with the producer's money, or give the money back.
            </Text>
            <div className="flex gap-x-2">
              <ActionButton state={p.actions.replace} variant="primary" onClick={() => setPanel("replace")}>
                Buy replacement
              </ActionButton>
              <ActionButton state={p.actions.return_money} variant="danger" onClick={() => setPanel("return")}>
                Give money back
              </ActionButton>
            </div>
          </div>
        )}

        {p.checks.length > 1 && (
          <div className="flex flex-col gap-y-1 px-6 py-4">
            <Text size="small" leading="compact" weight="plus">Earlier checks</Text>
            {p.checks.slice(1).map((c) => (
              <Text key={c.id} size="xsmall" className="text-ui-fg-subtle">
                {when(c.created_at)} · {checkLabel(c).text}{c.notes ? ` · ${c.notes}` : ""}
              </Text>
            ))}
          </div>
        )}
      </Container>

      {bill && (
        <Container className="divide-y p-0">
          <div className="flex items-center justify-between px-6 py-4">
            <div className="flex items-center gap-x-2">
              <Heading level="h2">Producer's bill</Heading>
              <Badge size="2xsmall" color={bill.status === "paid" ? "green" : "orange"}>{bill.status.replace(/_/g, " ")}</Badge>
            </div>
            <ActionButton state={p.actions.record_refund} onClick={() => setPanel("refund")}>
              Record refund
            </ActionButton>
          </div>
          <Row label="Bill total"><Text size="small" leading="compact">{money(bill.total, cur)}</Text></Row>
          <Row label="Paid by producer"><Text size="small" leading="compact">{money(bill.paid, cur)}</Text></Row>
          {bill.credits > 0 && <Row label="Credits"><Text size="small" leading="compact">−{money(bill.credits, cur)}</Text></Row>}
          {bill.refunded > 0 && <Row label="Refunded"><Text size="small" leading="compact">{money(bill.refunded, cur)}</Text></Row>}
          <Row label="Due back to producer">
            <Text size="small" leading="compact" weight="plus" className={bill.refund_due > 0 ? "text-ui-fg-error" : undefined}>
              {money(bill.refund_due, cur)}
            </Text>
          </Row>
          {bill.adjustments.length > 0 && (
            <div className="flex flex-col gap-y-1 px-6 py-4">
              {bill.adjustments.map((a) => (
                <Text key={a.id} size="xsmall" className="text-ui-fg-subtle">
                  {when(a.created_at)} ·{" "}
                  {a.kind === "refund"
                    ? `Refund sent ${money(a.amount, cur)}${a.method ? ` by ${a.method.replace(/_/g, " ")}` : ""}${a.reference ? ` (${a.reference})` : ""}`
                    : `${CREDIT_REASONS[a.reason] ?? a.reason} ${money(a.amount, cur)}`}
                  {a.inventory_order_id && a.inventory_order_id !== p.id ? ` · ${a.inventory_order_id}` : ""}
                </Text>
              ))}
            </div>
          )}
          {bill.orders.length > 1 && (
            <div className="flex flex-col gap-y-1 px-6 py-4">
              <Text size="small" leading="compact" weight="plus">On this bill</Text>
              {bill.orders.map((o) => (
                <div key={o.id} className="flex items-center justify-between">
                  {o.id === p.id ? <Text size="xsmall">{o.id} (this order)</Text> : orderLink(o.id)}
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    {o.supplier?.name ?? "—"} · {money(o.total_price, cur)} · {o.status}
                  </Text>
                </div>
              ))}
            </div>
          )}
        </Container>
      )}

      <RecordCheckDrawer
        orderId={p.id}
        budget={p.budget}
        currency={cur}
        tryNumber={p.try_number}
        maxTries={p.max_tries}
        open={panel === "check"}
        onOpenChange={close}
      />
      <ReplaceDrawer
        orderId={p.id}
        budget={p.budget}
        currency={cur}
        tryNumber={p.try_number}
        maxTries={p.max_tries}
        lines={p.lines}
        open={panel === "replace"}
        onOpenChange={close}
      />
      <ReturnMoneyDrawer orderId={p.id} budget={p.budget} currency={cur} open={panel === "return"} onOpenChange={close} />
      {bill && (
        <RecordRefundDrawer
          billId={bill.id}
          refundDue={bill.refund_due}
          currency={cur}
          open={panel === "refund"}
          onOpenChange={close}
        />
      )}
    </>
  );
};

export default InventoryOrderQualitySection;
