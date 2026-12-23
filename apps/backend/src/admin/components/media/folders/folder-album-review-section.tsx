import { Badge, Button, Checkbox, Container, Drawer, Heading, Input, Label, Select, Table, Text, toast, usePrompt } from "@medusajs/ui"
import { Link as LinkIcon, PaperPlane, Trash } from "@medusajs/icons"
import { useState } from "react"

import {
  AlbumReviewCard,
  AlbumReviewKind,
  AlbumReviewLink,
  useAlbumReviewLinks,
  useCreateAlbumReviewLink,
  useDraftAlbumProducts,
  useRevokeAlbumReviewLink,
} from "../../../hooks/api/album-review-links"
import { usePartners } from "../../../hooks/api/partners-admin"
import { ActionMenu } from "../../common/action-menu"

/**
 * #2909 — "Ask a partner": send this folder's photos on a one-tap link. The
 * partner swipes through the pieces and says mill-spun or hand-spun and the
 * wholesale and retail ₹ range per piece; the answers show here.
 */

const SPIN: Record<string, string> = { hand_spun: "Hand-spun", mill_spun: "Mill-spun", not_sure: "Not sure" }

const rupees = (lo: number | null | undefined, hi: number | null | undefined) => {
  const f = (n: number) => `₹${n.toLocaleString("en-IN")}`
  if (lo != null && hi != null) return lo === hi ? f(lo) : `${f(lo)}–${f(hi)}`
  if (lo != null) return `from ${f(lo)}`
  if (hi != null) return `up to ${f(hi)}`
  return "–"
}

const AskPartnerDrawer = ({
  folderId,
  folderName,
  open,
  onOpenChange,
}: {
  folderId: string
  folderName: string
  open: boolean
  onOpenChange: (o: boolean) => void
}) => {
  const [q, setQ] = useState("")
  const [partnerId, setPartnerId] = useState<string>("")
  const [label, setLabel] = useState(folderName)
  const [days, setDays] = useState("30")
  const [sendWhatsapp, setSendWhatsapp] = useState(true)
  const [notifyApp, setNotifyApp] = useState(false)
  const [kind, setKind] = useState<AlbumReviewKind>("piece")
  const [result, setResult] = useState<{ url: string; note: string } | null>(null)
  const { partners = [] } = usePartners({ q: q || undefined, limit: 20 } as any)
  const create = useCreateAlbumReviewLink(folderId)
  const prompt = usePrompt()

  const submit = async () => {
    if (!partnerId) return
    const partner = partners.find((p: any) => p.id === partnerId)
    if (sendWhatsapp || notifyApp) {
      const how = [sendWhatsapp ? "a WhatsApp with the link" : null, notifyApp ? "a notification in their app" : null]
        .filter(Boolean)
        .join(" and ")
      const ok = await prompt({
        title: "Tell the partner?",
        description: `${partner?.name ?? "The partner"} will get ${how}. A message cannot be taken back.`,
        confirmText: "Send",
        cancelText: "Cancel",
      })
      if (!ok) return
    }
    try {
      const out = await create.mutateAsync({
        partner_id: partnerId,
        kind,
        label: label.trim() || undefined,
        expires_in_days: Number(days) || 30,
        send_whatsapp: sendWhatsapp,
        notify_app: notifyApp,
      })
      const wa = !sendWhatsapp
        ? "Link made. It was not sent on WhatsApp: copy it and send it yourself."
        : out.whatsapp?.sent
          ? `Sent to ${out.partner.name} on WhatsApp.`
          : `Link made, but the WhatsApp did not go (${out.whatsapp?.reason ?? "unknown"}). Copy it and send it yourself.`
      const note = !notifyApp
        ? wa
        : `${wa} ${out.app_notified ? "App notification made." : "The app notification could not be made."}`
      setResult({ url: out.url, note })
      toast.success(note)
    } catch (e: any) {
      toast.error(e?.message ?? "Could not make the link")
    }
  }

  return (
    <Drawer open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) setResult(null) }}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>Ask a partner about these photos</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          {result ? (
            <div className="flex flex-col gap-y-3">
              <Text size="small">{result.note}</Text>
              <Text size="small" className="text-ui-fg-subtle">
                This is the only time the link is shown. Copy it now if you need it; a lost link is replaced by making another.
              </Text>
              <Input readOnly value={result.url} onFocus={(e) => e.currentTarget.select()} />
              <Button
                variant="secondary"
                onClick={() => navigator.clipboard.writeText(result.url).then(() => toast.success("Link copied"))}
              >
                <LinkIcon /> Copy link
              </Button>
            </div>
          ) : (
            <>
              <Text size="small" className="text-ui-fg-subtle">
                {kind === "fabric"
                  ? "The partner opens a one-tap link (no password), swipes through the fabrics and, for each, says what it is made of, the width, how many metres there are and the ₹ price for one metre. Photos of the same fabric can be clubbed and answered once."
                  : "The partner opens a one-tap link (no password), swipes through the pieces and, for each, says mill-spun or hand-spun and the wholesale and retail ₹ range per piece. Photos of the same piece can be clubbed and answered once."}
              </Text>
              <div className="flex flex-col gap-y-2">
                <Label>What do the photos show?</Label>
                <Select value={kind} onValueChange={(v) => setKind(v as AlbumReviewKind)}>
                  <Select.Trigger>
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value="piece">Pieces (price per piece, spinning)</Select.Item>
                    <Select.Item value="fabric">Fabric (price per metre, metres, width)</Select.Item>
                  </Select.Content>
                </Select>
              </div>
              <div className="flex flex-col gap-y-2">
                <Label>Partner</Label>
                <Input placeholder="Search partners" value={q} onChange={(e) => setQ(e.target.value)} />
                <Select value={partnerId} onValueChange={setPartnerId}>
                  <Select.Trigger>
                    <Select.Value placeholder="Choose a partner" />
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
              <div className="flex flex-col gap-y-2">
                <Label>Heading on their page</Label>
                <Input value={label} onChange={(e) => setLabel(e.target.value)} />
              </div>
              <div className="flex flex-col gap-y-2">
                <Label>Link works for (days)</Label>
                <Input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} />
              </div>
              <div className="flex items-center gap-x-2">
                <Checkbox id="ar-send" checked={sendWhatsapp} onCheckedChange={(v) => setSendWhatsapp(v === true)} />
                <Label htmlFor="ar-send">Send it to them on WhatsApp</Label>
              </div>
              <div className="flex items-center gap-x-2">
                <Checkbox id="ar-app" checked={notifyApp} onCheckedChange={(v) => setNotifyApp(v === true)} />
                <Label htmlFor="ar-app">Also notify them in their app</Label>
              </div>
              {notifyApp && kind === "fabric" && (
                <Text size="xsmall" className="text-ui-fg-muted">
                  The phone apps cannot answer a fabric album yet. The notification opens it in the partner web app;
                  WhatsApp is the surer way for fabric.
                </Text>
              )}
            </>
          )}
        </Drawer.Body>
        <Drawer.Footer>
          <Drawer.Close asChild>
            <Button variant="secondary">{result ? "Done" : "Cancel"}</Button>
          </Drawer.Close>
          {!result && (
            <Button disabled={!partnerId} isLoading={create.isPending} onClick={submit}>
              <PaperPlane /> {sendWhatsapp || notifyApp ? "Make link and send" : "Make link"}
            </Button>
          )}
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

const metres = (n: number | null | undefined) => (n != null ? `${n.toLocaleString("en-IN")} m` : "–")

const AnswersTable = ({ cards, kind }: { cards: AlbumReviewCard[]; kind: AlbumReviewKind }) => {
  const answered = cards.filter((c) => c.answered)
  if (!answered.length) {
    return (
      <Text size="small" className="text-ui-fg-muted px-6 py-4">
        No answers yet.
      </Text>
    )
  }
  return (
    <div className="overflow-x-auto">
      <Table>
        <Table.Header>
          <Table.Row>
            <Table.HeaderCell>{kind === "fabric" ? "Fabric" : "Piece"}</Table.HeaderCell>
            {kind === "fabric" ? (
              <>
                <Table.HeaderCell>Made of</Table.HeaderCell>
                <Table.HeaderCell>Width</Table.HeaderCell>
                <Table.HeaderCell>Metres</Table.HeaderCell>
                <Table.HeaderCell>₹ per metre</Table.HeaderCell>
                <Table.HeaderCell>Smallest length</Table.HeaderCell>
              </>
            ) : (
              <>
                <Table.HeaderCell>Spinning</Table.HeaderCell>
                <Table.HeaderCell>Wholesale</Table.HeaderCell>
                <Table.HeaderCell>Retail</Table.HeaderCell>
              </>
            )}
            <Table.HeaderCell>Note</Table.HeaderCell>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {answered.map((c) => (
            <Table.Row key={c.key}>
              <Table.Cell>
                <div className="flex gap-x-1">
                  {c.photos.slice(0, 4).map((p) => (
                    <a key={p.id} href={p.url} target="_blank" rel="noreferrer">
                      <img src={p.url} alt="" className="size-10 rounded object-cover" />
                    </a>
                  ))}
                  {c.photos.length > 4 && <Text size="xsmall">+{c.photos.length - 4}</Text>}
                </div>
              </Table.Cell>
              {kind === "fabric" ? (
                <>
                  <Table.Cell>{c.answer?.fibre ?? "–"}</Table.Cell>
                  <Table.Cell>{c.answer?.width != null ? `${c.answer.width} ${c.answer.width_unit ?? ""}` : "–"}</Table.Cell>
                  <Table.Cell>{metres(c.answer?.metres_available)}</Table.Cell>
                  <Table.Cell>{c.answer?.price_per_metre != null ? rupees(c.answer.price_per_metre, c.answer.price_per_metre) : "–"}</Table.Cell>
                  <Table.Cell>{metres(c.answer?.min_length_m)}</Table.Cell>
                </>
              ) : (
                <>
                  <Table.Cell>{c.answer?.spinning ? SPIN[c.answer.spinning] : "–"}</Table.Cell>
                  <Table.Cell>{rupees(c.answer?.wholesale_min, c.answer?.wholesale_max)}</Table.Cell>
                  <Table.Cell>{rupees(c.answer?.retail_min, c.answer?.retail_max)}</Table.Cell>
                </>
              )}
              <Table.Cell className="max-w-[240px] truncate">{c.answer?.note ?? ""}</Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table>
    </div>
  )
}

/**
 * Answered pieces → draft products. Previews first (how many, already-drafted
 * skips), then asks. Drafts are on no sales channel; prices stay empty unless
 * the partner's retail figure is chosen.
 */
const DraftProductsButton = ({ link, folderId }: { link: AlbumReviewLink; folderId: string }) => {
  const draft = useDraftAlbumProducts(folderId)
  const prompt = usePrompt()
  const isFabric = link.kind === "fabric"
  const [priceFrom, setPriceFrom] = useState<"none" | "retail_max" | "price_per_metre">("none")
  const [toPartnerStore, setToPartnerStore] = useState(false)
  if (!link.answered_cards) return null
  const run = async () => {
    try {
      const plan = await draft.mutateAsync({
        linkId: link.id,
        preview: true,
        price_from: priceFrom,
        to_partner_store: toPartnerStore,
      })
      if (!plan.to_create) {
        toast.info("Every answered piece already has a draft product.")
        return
      }
      const skipped = plan.plan.filter((p) => p.skipped === "already_drafted").length
      const ok = await prompt({
        title: `Make ${plan.to_create} draft product${plan.to_create === 1 ? "" : "s"}?`,
        description:
          (isFabric
            ? `One per answered fabric, with its photos, what it is made of, width, metres and the partner's price per metre in the description. `
            : `One per answered piece, with its photos, the spinning and the partner's prices in the description. `) +
          (priceFrom === "none"
            ? "No price is set. "
            : priceFrom === "price_per_metre"
              ? "Price = the partner's price for one metre, in ₹. "
              : "Price = the partner's top retail figure, in ₹. ") +
          (plan.with_analysis
            ? `${plan.with_analysis} of ${plan.to_create} get their title and description from the photo analysis; the rest are named "Piece N". `
            : `No photo analysis yet, so titles are "Piece N". Run "Extract Features of All Media" on this folder first for real titles. `) +
          (plan.store
            ? `They go into the partner's store (${plan.store.store_name ?? plan.store.store_id}) as drafts; the partner is not told. `
            : `They stay as drafts on no store until you publish them.`) +
          (skipped ? ` ${skipped} piece${skipped === 1 ? " was" : "s were"} already drafted and will be skipped.` : ""),
        confirmText: "Make drafts",
        cancelText: "Cancel",
      })
      if (!ok) return
      const out = await draft.mutateAsync({
        linkId: link.id,
        preview: false,
        price_from: priceFrom,
        to_partner_store: toPartnerStore,
      })
      toast.success(`${out.created.length} draft product${out.created.length === 1 ? "" : "s"} made. Find them under Products, status Draft.`)
    } catch (e: any) {
      toast.error(e?.message ?? "Could not make the drafts")
    }
  }
  return (
    <div className="flex items-center gap-x-2 px-6 pb-3">
      <Select value={priceFrom} onValueChange={(v) => setPriceFrom(v as any)} size="small">
        <Select.Trigger className="w-[220px]">
          <Select.Value />
        </Select.Trigger>
        <Select.Content>
          <Select.Item value="none">No price</Select.Item>
          {isFabric ? (
            <Select.Item value="price_per_metre">Price = partner's ₹ per metre</Select.Item>
          ) : (
            <Select.Item value="retail_max">Price = partner's top retail ₹</Select.Item>
          )}
        </Select.Content>
      </Select>
      <div className="flex items-center gap-x-2">
        <Checkbox
          id={`ar-store-${link.id}`}
          checked={toPartnerStore}
          onCheckedChange={(v) => setToPartnerStore(v === true)}
        />
        <Label htmlFor={`ar-store-${link.id}`}>In the partner's store</Label>
      </div>
      <Button size="small" variant="secondary" isLoading={draft.isPending} onClick={run}>
        Make draft products
      </Button>
    </div>
  )
}

const LinkBlock = ({ link, folderId }: { link: AlbumReviewLink; folderId: string }) => {
  const revoke = useRevokeAlbumReviewLink(folderId)
  const prompt = usePrompt()
  const status = link.revoked_at ? "Revoked" : link.usable ? "Open" : "Expired"
  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between px-6 py-3">
        <div className="flex flex-col">
          <Text size="small" weight="plus">
            {link.partner_name ?? link.partner_id ?? "Partner"} · {link.answered_cards} of {link.cards.length}{" "}
            {link.kind === "fabric" ? "fabrics" : "pieces"} answered
          </Text>
          <Text size="xsmall" className="text-ui-fg-muted">
            {link.sent_at ? `Sent on WhatsApp ${new Date(link.sent_at).toLocaleDateString()}` : "Not sent on WhatsApp"}
            {link.expires_at ? ` · works until ${new Date(link.expires_at).toLocaleDateString()}` : ""}
          </Text>
        </div>
        <div className="flex items-center gap-x-2">
          <Badge size="2xsmall" color={status === "Open" ? "green" : "grey"}>
            {status}
          </Badge>
          {status === "Open" && (
            <ActionMenu
              groups={[
                {
                  actions: [
                    {
                      label: "Revoke link",
                      icon: <Trash />,
                      onClick: async () => {
                        const ok = await prompt({
                          title: "Revoke this link?",
                          description: "The partner's page will say the link has expired. Answers already given are kept.",
                          confirmText: "Revoke",
                          cancelText: "Cancel",
                        })
                        if (ok) revoke.mutate(link.id, { onSuccess: () => toast.success("Link revoked") })
                      },
                    },
                  ],
                },
              ]}
            />
          )}
        </div>
      </div>
      <DraftProductsButton link={link} folderId={folderId} />
      <AnswersTable cards={link.cards} kind={link.kind === "fabric" ? "fabric" : "piece"} />
    </div>
  )
}

export const FolderAlbumReviewSection = ({ folderId, folderName }: { folderId: string; folderName: string }) => {
  const [open, setOpen] = useState(false)
  const { links, isLoading } = useAlbumReviewLinks(folderId)
  return (
    <>
      <Container className="divide-y p-0">
        <div className="flex items-center justify-between px-6 py-4">
          <div className="flex flex-col">
            <Heading level="h2">Partner details</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Prices and details per piece or per fabric, from a partner
            </Text>
          </div>
          <Button variant="secondary" size="small" onClick={() => setOpen(true)}>
            <PaperPlane /> Ask a partner
          </Button>
        </div>
        {isLoading ? (
          <Text size="small" className="text-ui-fg-muted px-6 py-4">
            Loading...
          </Text>
        ) : !links.length ? (
          <Text size="small" className="text-ui-fg-muted px-6 py-4">
            Not sent to anyone yet.
          </Text>
        ) : (
          links.map((l) => <LinkBlock key={l.id} link={l} folderId={folderId} />)
        )}
      </Container>
      <AskPartnerDrawer folderId={folderId} folderName={folderName} open={open} onOpenChange={setOpen} />
    </>
  )
}
