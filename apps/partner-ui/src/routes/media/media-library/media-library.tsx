import { ArrowRightMini, Folder, Pencil, Trash } from "@medusajs/icons"
import { Button, Container, Heading, Input, Select, Text, clx, toast, usePrompt } from "@medusajs/ui"
import { useEffect } from "react"
import { useTranslation } from "react-i18next"
import { Link, useNavigate, useSearchParams } from "react-router-dom"

import { ActionMenu } from "../../../components/common/action-menu"
import { CardGridSkeleton } from "../../../components/common/skeleton"
import { SingleColumnPage } from "../../../components/layout/pages"
import {
  useDeleteMediaFolder,
  useMediaFiles,
  useMediaFolders,
  type MediaFile,
  type MediaFolder,
} from "../../../hooks/api/partner-media"
import { useDebouncedSearch } from "../../../hooks/use-debounced-search"
import { folderTrail } from "../common/folder-tree"
import { MediaPreview, mediaName } from "../common/media-preview"

const GRID = "grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6"
const KINDS = ["image", "video", "document"] as const

/**
 * Every file the partner uploaded, in their own folders. The folder, search
 * and kind are in the address, so a file or a form opened on top of the page
 * closes back to the same view.
 */
export const MediaLibrary = () => {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const folderId = params.get("folder")
  const kind = params.get("kind") ?? "all"

  const { searchValue, onSearchValueChange, query: q } = useDebouncedSearch()
  // Searching or filtering looks through every folder.
  const narrowed = !!q || kind !== "all"

  const folders = useMediaFolders()
  const trail = folderTrail(folders.folders, folderId)
  const folder = trail.at(-1)
  const folderGone = !!folderId && !folders.isPending && !folders.isError && !folder

  const media = useMediaFiles({
    q,
    file_type: kind === "all" ? undefined : kind,
    folder_id: narrowed ? undefined : folderId ?? "root",
  })

  const shownFolders = q
    ? folders.folders.filter((f) => f.name.toLowerCase().includes(q.toLowerCase()))
    : kind !== "all"
      ? []
      : folders.folders.filter((f) => (f.parent_folder_id ?? null) === folderId)

  // Going into a folder from search results shows the folder, not the search.
  useEffect(() => {
    onSearchValueChange("")
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderId])

  const setKind = (value: string) =>
    setParams(
      (prev) => {
        if (value === "all") prev.delete("kind")
        else prev.set("kind", value)
        return prev
      },
      { replace: true }
    )

  const isPending = media.isPending || folders.isPending
  const failed = media.isError || folders.isError
  const isEmpty = !media.files.length && !shownFolders.length

  return (
    <SingleColumnPage widgets={{ before: [], after: [] }} hasOutlet>
      <Container className="divide-y p-0">
        <div className="flex items-center justify-between gap-x-4 px-6 py-4">
          <div className="min-w-0">
            {trail.length > 0 && <FolderPath trail={trail} />}
            <div className="flex items-center gap-x-1">
              <Heading className="truncate">{folder?.name ?? t("partner.media.title")}</Heading>
              {folder && <FolderActions folder={folder} />}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-x-2">
            <Button size="small" variant="secondary" asChild>
              <Link to={{ pathname: "folders/create", search: params.toString() }}>
                {t("partner.media.newFolder")}
              </Link>
            </Button>
            <Button size="small" asChild>
              <Link to={{ pathname: "upload", search: params.toString() }}>{t("partner.media.upload")}</Link>
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-x-2 px-6 py-3">
          <div className="min-w-0 flex-1 sm:max-w-xs">
            <Input
              type="search"
              size="small"
              value={searchValue}
              onChange={(e) => onSearchValueChange(e.target.value)}
              placeholder={t("partner.media.search")}
              aria-label={t("partner.media.search")}
            />
          </div>
          <div className="w-36 shrink-0">
            <Select size="small" value={kind} onValueChange={setKind}>
              <Select.Trigger aria-label={t("partner.media.kindLabel")}>
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                <Select.Item value="all">{t("partner.media.kinds.all")}</Select.Item>
                {KINDS.map((k) => (
                  <Select.Item key={k} value={k}>
                    {t(`partner.media.kinds.${k}`)}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
          </div>
        </div>

        <div className="px-6 py-6">
          {failed ? (
            <Message title={t("partner.media.failed")} hint={(media.error ?? folders.error)?.message}>
              <Button
                size="small"
                variant="secondary"
                onClick={() => {
                  if (media.isError) void media.refetch()
                  if (folders.isError) void folders.refetch()
                }}
              >
                {t("partner.media.tryAgain")}
              </Button>
            </Message>
          ) : isPending ? (
            <CardGridSkeleton cards={12} className={GRID} cardClassName="aspect-square h-auto" />
          ) : folderGone ? (
            <Message title={t("partner.media.folderGone")}>
              <Button size="small" variant="secondary" asChild>
                <Link to="/media">{t("partner.media.title")}</Link>
              </Button>
            </Message>
          ) : isEmpty ? (
            narrowed ? (
              <Message title={t("partner.media.noMatch")} hint={t("partner.media.noMatchHint")} />
            ) : folder ? (
              <Message title={t("partner.media.folderEmpty")} hint={t("partner.media.folderEmptyHint")} />
            ) : (
              <Message title={t("partner.media.empty")} hint={t("partner.media.emptyHint")} />
            )
          ) : (
            <div className="flex flex-col gap-y-6">
              {shownFolders.length > 0 && (
                <ul
                  aria-label={t("partner.media.folders")}
                  className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
                >
                  {shownFolders.map((f) => (
                    <li key={f.id}>
                      <FolderTile folder={f} />
                    </li>
                  ))}
                </ul>
              )}
              {media.files.length > 0 && (
                <ul aria-label={t("partner.media.files")} className={GRID}>
                  {media.files.map((file) => (
                    <li key={file.id} className="min-w-0">
                      <FileTile file={file} search={params.toString()} />
                    </li>
                  ))}
                </ul>
              )}
              {media.hasNextPage && (
                <div className="flex justify-center">
                  <Button
                    size="small"
                    variant="secondary"
                    isLoading={media.isFetchingNextPage}
                    onClick={() => media.fetchNextPage()}
                  >
                    {t("partner.media.showMore")}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </Container>
    </SingleColumnPage>
  )
}

const FolderPath = ({ trail }: { trail: MediaFolder[] }) => {
  const { t } = useTranslation()
  return (
    <nav aria-label={t("partner.media.folderPath")} className="text-ui-fg-muted txt-compact-small flex min-w-0 items-center gap-x-1">
      <Link to="/media" className="hover:text-ui-fg-subtle shrink-0">
        {t("partner.media.title")}
      </Link>
      {trail.slice(0, -1).map((f) => (
        <span key={f.id} className="flex min-w-0 items-center gap-x-1">
          <ArrowRightMini className="shrink-0 rtl:rotate-180" />
          <Link to={`/media?folder=${f.id}`} className="hover:text-ui-fg-subtle truncate">
            {f.name}
          </Link>
        </span>
      ))}
    </nav>
  )
}

const FolderActions = ({ folder }: { folder: MediaFolder }) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const navigate = useNavigate()
  const { mutate } = useDeleteMediaFolder(folder.id)

  const remove = async () => {
    const yes = await prompt({
      title: t("partner.media.deleteFolderTitle", { name: folder.name }),
      description: t("partner.media.deleteFolderHint"),
      confirmText: t("actions.delete"),
      cancelText: t("actions.cancel"),
    })
    if (!yes) return
    mutate(undefined, {
      onSuccess: () => {
        toast.success(t("partner.media.folderDeleted"))
        navigate(folder.parent_folder_id ? `/media?folder=${folder.parent_folder_id}` : "/media", { replace: true })
      },
      onError: (e) => toast.error(e.message),
    })
  }

  return (
    <ActionMenu
      groups={[
        {
          actions: [
            {
              icon: <Pencil />,
              label: t("partner.media.editFolder"),
              to: `folders/${folder.id}/edit?folder=${folder.id}`,
            },
          ],
        },
        { actions: [{ icon: <Trash />, label: t("actions.delete"), onClick: () => void remove() }] },
      ]}
    />
  )
}

const TILE_FOCUS = "focus-visible:shadow-borders-focus outline-none"

const FolderTile = ({ folder }: { folder: MediaFolder }) => (
  <Link
    to={`/media?folder=${folder.id}`}
    className={clx(
      "bg-ui-bg-component shadow-elevation-card-rest hover:bg-ui-bg-component-hover transition-fg flex items-center gap-x-3 rounded-lg px-3 py-2.5",
      TILE_FOCUS
    )}
  >
    <Folder className="text-ui-fg-subtle shrink-0" />
    <Text size="small" weight="plus" leading="compact" className="truncate">
      {folder.name}
    </Text>
  </Link>
)

const FileTile = ({ file, search }: { file: MediaFile; search: string }) => (
  <Link to={{ pathname: file.id, search }} className={clx("group flex flex-col gap-y-1.5 rounded-lg", TILE_FOCUS)}>
    <div className="bg-ui-bg-subtle shadow-elevation-card-rest group-hover:shadow-elevation-card-hover transition-fg aspect-square overflow-hidden rounded-lg">
      <MediaPreview file={file} />
    </div>
    <Text size="xsmall" leading="compact" className="text-ui-fg-subtle truncate">
      {mediaName(file)}
    </Text>
  </Link>
)

const Message = ({ title, hint, children }: { title: string; hint?: string; children?: React.ReactNode }) => (
  <div className="flex min-h-[200px] flex-col items-center justify-center gap-y-4 text-center">
    <div className="flex flex-col gap-y-1">
      <Text size="small" leading="compact" weight="plus">
        {title}
      </Text>
      {hint && (
        <Text size="small" className="text-ui-fg-subtle">
          {hint}
        </Text>
      )}
    </div>
    {children}
  </div>
)
