import { ArrowUpRightOnBox } from "@medusajs/icons"
import { Alert, Button, Heading, Label, Select, Text, toast, usePrompt } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useParams } from "react-router-dom"

import { ListSkeleton, LoadingRegion, Skeleton } from "../../../components/common/skeleton"
import { RouteDrawer, useRouteModal } from "../../../components/modals"
import {
  useDeleteMedia,
  useDetachMedia,
  useMediaFile,
  useMediaFolders,
  useMoveMedia,
  type MediaFile,
  type MediaUse,
} from "../../../hooks/api/partner-media"
import { useDate } from "../../../hooks/use-date"
import { useInstanceState } from "../../../lib/client/instance"
import { formatFileSize } from "../../../lib/format-file-size"
import { folderDestinations } from "../common/folder-tree"
import { MediaPreview, mediaName } from "../common/media-preview"
import { TOP } from "../media-folder-form/media-folder-form"
import { AttachForm } from "./attach-form"

/** One file: what it is, which folder it is in, where it is used. */
export const MediaDetail = () => {
  const { t } = useTranslation()
  const { id } = useParams()
  const { file, uses, isError, error } = useMediaFile(id!)

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading className="truncate">{file ? mediaName(file) : t("partner.media.file")}</Heading>
        </RouteDrawer.Title>
      </RouteDrawer.Header>
      {file ? (
        <Detail file={file} uses={uses} />
      ) : isError ? (
        <RouteDrawer.Body>
          <Text size="small" className="text-ui-fg-subtle">
            {error?.status === 404 ? t("partner.media.fileGone") : error?.message}
          </Text>
        </RouteDrawer.Body>
      ) : (
        <RouteDrawer.Body>
          <LoadingRegion>
            <Skeleton className="aspect-square h-auto w-full rounded-lg" />
          </LoadingRegion>
          <ListSkeleton rows={2} className="px-0 py-4" />
        </RouteDrawer.Body>
      )}
    </RouteDrawer>
  )
}

const Detail = ({ file, uses }: { file: MediaFile; uses: MediaUse[] }) => {
  const { t } = useTranslation()
  const { getFullDate } = useDate()
  const { handleSuccess } = useRouteModal()
  const prompt = usePrompt()
  const ownServer = useInstanceState().status !== "none"
  const remove = useDeleteMedia(file.id)
  const [blocked, setBlocked] = useState(false)

  const attached = uses.filter((u) => u.attached)
  const places = uses.map((u) => {
    const place = t(`partner.media.places.${u.type}`)
    return u.name && u.type !== "storefront" ? `${u.name} (${place})` : place
  })

  const onDelete = async () => {
    if (attached.length) {
      setBlocked(true)
      return
    }
    const yes = await prompt({
      title: t("partner.media.deleteTitle"),
      description: [
        uses.length
          ? t("partner.media.deleteUsed", { places: [...new Set(places)].join(", ") })
          : t("partner.media.deleteHint"),
        // JYT cannot look into a store that runs on its own server.
        ownServer && t("partner.media.deleteOwnServer"),
      ]
        .filter(Boolean)
        .join(" "),
      confirmText: uses.length ? t("partner.media.deleteAnyway") : t("actions.delete"),
      cancelText: t("actions.cancel"),
    })
    if (!yes) return
    remove.mutate(
      { evenIfUsed: uses.length > 0 },
      {
        onSuccess: () => {
          toast.success(t("partner.media.deleted"))
          handleSuccess()
        },
        onError: (e) => toast.error(e.message),
      }
    )
  }

  return (
    <>
      <RouteDrawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
        <div className="flex flex-col gap-y-2">
          <div className="bg-ui-bg-subtle aspect-[4/3] overflow-hidden rounded-lg border">
            <MediaPreview file={file} large />
          </div>
          <div className="flex items-center justify-between gap-x-4">
            <Text size="small" className="text-ui-fg-subtle">
              {[formatFileSize(file.file_size, 1), getFullDate({ date: file.created_at })].join(" · ")}
            </Text>
            <a
              href={file.file_path}
              target="_blank"
              rel="noopener noreferrer"
              className="text-ui-fg-interactive hover:text-ui-fg-interactive-hover txt-compact-small-plus flex shrink-0 items-center gap-x-1"
            >
              {t("partner.media.open")}
              <ArrowUpRightOnBox />
            </a>
          </div>
        </div>

        <FolderPicker file={file} />

        <section className="flex flex-col gap-y-3" aria-labelledby="media-uses">
          <Heading level="h2" id="media-uses">
            {t("partner.media.usedOn")}
          </Heading>
          {blocked && attached.length > 0 && (
            <Alert variant="warning">{t("partner.media.takeOffFirst")}</Alert>
          )}
          {uses.length ? (
            <ul className="shadow-elevation-card-rest bg-ui-bg-component divide-y rounded-lg">
              {uses.map((use) => (
                <UseRow key={`${use.type}:${use.id}`} fileId={file.id} use={use} />
              ))}
            </ul>
          ) : (
            <Text size="small" className="text-ui-fg-subtle">
              {t("partner.media.notUsed")}
            </Text>
          )}
          <AttachForm fileId={file.id} uses={uses} />
        </section>
      </RouteDrawer.Body>
      <RouteDrawer.Footer>
        <div className="flex w-full items-center justify-between gap-x-2">
          <Button size="small" variant="danger" onClick={() => void onDelete()} isLoading={remove.isPending}>
            {t("actions.delete")}
          </Button>
          <RouteDrawer.Close asChild>
            <Button size="small" variant="secondary">
              {t("actions.close")}
            </Button>
          </RouteDrawer.Close>
        </div>
      </RouteDrawer.Footer>
    </>
  )
}

const PAGES: Partial<Record<MediaUse["type"], (id: string) => string>> = {
  design: (id) => `/designs/${id}`,
  production_run: (id) => `/production-runs/${id}`,
  product: (id) => `/products/${id}`,
}

const UseRow = ({ fileId, use }: { fileId: string; use: MediaUse }) => {
  const { t } = useTranslation()
  const detach = useDetachMedia(fileId)
  const place = t(`partner.media.places.${use.type}`)
  const page = PAGES[use.type]?.(use.id)
  const name = use.type === "storefront" && use.name === "store design" ? t("partner.media.storeDesign") : use.name || place

  return (
    <li className="flex items-center justify-between gap-x-4 px-4 py-2.5">
      <div className="min-w-0">
        <Text size="small" weight="plus" leading="compact" className="truncate">
          {page ? (
            <Link to={page} className="hover:text-ui-fg-interactive">
              {name}
            </Link>
          ) : (
            name
          )}
        </Text>
        <Text size="xsmall" className="text-ui-fg-subtle">
          {place}
        </Text>
      </div>
      {use.attached && use.type !== "storefront" && (
        <Button
          size="small"
          variant="transparent"
          isLoading={detach.isPending}
          aria-label={t("partner.media.takeOffFrom", { name })}
          onClick={() =>
            detach.mutate(
              { target_type: use.type as Exclude<MediaUse["type"], "storefront">, target_id: use.id },
              {
                onSuccess: () => {
                  toast.success(t("partner.media.takenOff"))
                },
                onError: (e) => {
                  toast.error(e.message)
                },
              }
            )
          }
        >
          {t("partner.media.takeOff")}
        </Button>
      )}
    </li>
  )
}

const FolderPicker = ({ file }: { file: MediaFile }) => {
  const { t } = useTranslation()
  const { folders } = useMediaFolders()
  const move = useMoveMedia(file.id)
  if (!folders.length) return null

  return (
    <div className="flex flex-col gap-y-2">
      <Label size="small" weight="plus" htmlFor="media-folder">
        {t("partner.media.folder")}
      </Label>
      <Select
        value={file.folder_id ?? TOP}
        disabled={move.isPending}
        onValueChange={(to) =>
          move.mutate(to === TOP ? null : to, {
            onSuccess: () => {
              toast.success(t("partner.media.moved"))
            },
            onError: (e) => {
              toast.error(e.message)
            },
          })
        }
      >
        <Select.Trigger id="media-folder">
          <Select.Value />
        </Select.Trigger>
        <Select.Content>
          <Select.Item value={TOP}>{t("partner.media.noFolder")}</Select.Item>
          {folderDestinations(folders).map((d) => (
            <Select.Item key={d.value} value={d.value}>
              {d.label}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
    </div>
  )
}
