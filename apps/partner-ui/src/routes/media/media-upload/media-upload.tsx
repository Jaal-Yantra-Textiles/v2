import { CheckCircleSolid } from "@medusajs/icons"
import { Button, Heading, Text, clx, toast } from "@medusajs/ui"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"

import { FileUpload, type FileType } from "../../../components/common/file-upload"
import { RouteFocusModal, useRouteModal } from "../../../components/modals"
import { uploadToLibrary, useMediaFolders } from "../../../hooks/api/partner-media"
import { formatFileSize } from "../../../lib/format-file-size"
import { folderLabel } from "../common/folder-tree"

const FORMATS = [
  "image/*",
  "video/*",
  "audio/*",
  "application/pdf",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".csv",
  ".zip",
]
const MAX_FILE_SIZE = 5 * 1024 * 1024 * 1024 // as Shared folders
const AT_ONCE = 3

type Row = { id: string; file: File; state: "waiting" | "sending" | "done" | "failed"; pct: number; error?: string }

/**
 * Add several files to the open folder. Each file starts as soon as it is
 * picked and says how far it is; one that fails can be tried again without
 * sending the others twice. Closing the window does not stop what is on its
 * way.
 */
export const MediaUpload = () => {
  const { t } = useTranslation()
  return (
    <RouteFocusModal>
      <RouteFocusModal.Title asChild>
        <span className="sr-only">{t("partner.media.uploadTitle")}</span>
      </RouteFocusModal.Title>
      <RouteFocusModal.Description asChild>
        <span className="sr-only">{t("partner.media.uploadHint")}</span>
      </RouteFocusModal.Description>
      <UploadBody />
    </RouteFocusModal>
  )
}

const UploadBody = () => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const [params] = useSearchParams()
  const folderId = params.get("folder")
  const { folders } = useMediaFolders()
  const folderName = folderId ? folderLabel(folders, folderId) : ""

  const [rows, setRows] = useState<Row[]>([])
  const queue = useRef<Row[]>([])
  const running = useRef(0)
  const open = useRef(true)
  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
    }
  }, [])

  const patch = (id: string, change: Partial<Row>) =>
    setRows((all) => all.map((r) => (r.id === id ? { ...r, ...change } : r)))

  const pump = () => {
    while (running.current < AT_ONCE && queue.current.length) {
      const row = queue.current.shift()!
      running.current++
      patch(row.id, { state: "sending", pct: 0, error: undefined })
      uploadToLibrary(row.file, folderId, (pct) => patch(row.id, { pct }))
        .then(() => patch(row.id, { state: "done", pct: 100 }))
        .catch((e: Error) => {
          patch(row.id, { state: "failed", error: e.message })
          // Nobody is looking at the row any more.
          if (!open.current) toast.error(t("partner.media.uploadFailed", { name: row.file.name }))
        })
        .finally(() => {
          running.current--
          pump()
        })
    }
  }

  const send = (added: Row[]) => {
    queue.current.push(...added)
    pump()
  }

  const onPicked = (files: FileType[], rejected?: Array<{ file: File }>) => {
    if (rejected?.length) {
      toast.error(t("partner.media.tooLarge", { names: rejected.map((r) => r.file.name).join(", ") }))
    }
    // The row shows a name, not a picture: let go of the preview copy.
    files.forEach((f) => URL.revokeObjectURL(f.url))
    const added = files.map((f): Row => ({ id: f.id, file: f.file, state: "waiting", pct: 0 }))
    setRows((all) => [...all, ...added])
    send(added)
  }

  const done = rows.filter((r) => r.state === "done").length
  const busy = rows.some((r) => r.state === "waiting" || r.state === "sending")

  return (
    <div className="flex size-full flex-col overflow-hidden">
      <RouteFocusModal.Header />
      <RouteFocusModal.Body className="flex flex-1 flex-col items-center overflow-y-auto px-4 py-8 sm:py-16">
        <div className="flex w-full max-w-[560px] flex-col gap-y-6">
          <div>
            <Heading>{t("partner.media.uploadTitle")}</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              {folderName ? t("partner.media.uploadInto", { folder: folderName }) : t("partner.media.uploadHint")}
            </Text>
          </div>
          <FileUpload
            label={t("partner.media.dropLabel")}
            hint={t("partner.media.dropHint")}
            formats={FORMATS}
            maxFileSize={MAX_FILE_SIZE}
            onUploaded={onPicked}
          />
          {rows.length > 0 && (
            <div className="flex flex-col gap-y-2">
              <Text size="small" weight="plus" role="status">
                {t("partner.media.uploadCount", { done, total: rows.length })}
              </Text>
              <ul className="flex flex-col gap-y-2">
                {rows.map((row) => (
                  <UploadRow key={row.id} row={row} onRetry={() => send([row])} />
                ))}
              </ul>
              {busy && (
                <Text size="xsmall" className="text-ui-fg-muted">
                  {t("partner.media.uploadCarriesOn")}
                </Text>
              )}
            </div>
          )}
        </div>
      </RouteFocusModal.Body>
      <RouteFocusModal.Footer>
        <Button size="small" variant={rows.length ? "primary" : "secondary"} onClick={() => handleSuccess()}>
          {rows.length ? t("partner.media.done") : t("actions.cancel")}
        </Button>
      </RouteFocusModal.Footer>
    </div>
  )
}

const UploadRow = ({ row, onRetry }: { row: Row; onRetry: () => void }) => {
  const { t } = useTranslation()
  return (
    <li className="bg-ui-bg-component shadow-elevation-card-rest flex flex-col gap-y-2 rounded-lg px-3 py-2">
      <div className="flex items-center gap-x-3">
        <Text size="small" leading="compact" className="min-w-0 flex-1 truncate">
          {row.file.name}
        </Text>
        {row.state === "done" ? (
          <CheckCircleSolid className="text-ui-tag-green-icon shrink-0" aria-label={t("partner.media.uploaded")} />
        ) : row.state === "failed" ? (
          <Button size="small" variant="transparent" onClick={onRetry}>
            {t("partner.media.tryAgain")}
          </Button>
        ) : (
          <Text size="xsmall" className="text-ui-fg-muted shrink-0">
            {row.state === "sending" && row.pct > 0 ? `${row.pct}%` : formatFileSize(row.file.size, 1)}
          </Text>
        )}
      </div>
      {row.state === "failed" ? (
        <Text size="xsmall" className="text-ui-fg-error" role="alert">
          {row.error || t("partner.media.uploadFailed", { name: row.file.name })}
        </Text>
      ) : (
        row.state !== "done" && (
          <div
            role="progressbar"
            aria-label={row.file.name}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={row.pct}
            className="bg-ui-bg-subtle h-1 overflow-hidden rounded-full"
          >
            <div
              className={clx(
                "bg-ui-bg-interactive h-full rounded-full transition-[width]",
                row.state === "sending" && row.pct === 0 && "animate-pulse"
              )}
              style={{ width: `${row.state === "sending" ? Math.max(row.pct, 8) : 0}%` }}
            />
          </div>
        )
      )}
    </li>
  )
}
