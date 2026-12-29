import { zodResolver } from "@hookform/resolvers/zod"
import { z as zod } from "@medusajs/framework/zod"
import { Button, Heading, Input, Select, toast } from "@medusajs/ui"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { useParams, useSearchParams } from "react-router-dom"

import { Form } from "../../../components/common/form"
import { FormSkeleton } from "../../../components/common/skeleton"
import { RouteDrawer, useRouteModal } from "../../../components/modals"
import { KeyboundForm } from "../../../components/utilities/keybound-form"
import {
  useCreateMediaFolder,
  useMediaFolders,
  useUpdateMediaFolder,
  type MediaFolder,
} from "../../../hooks/api/partner-media"
import { folderDestinations } from "../common/folder-tree"

/** Select has no empty value; this one stands for "in no folder". */
export const TOP = "top"

const schema = zod.object({ name: zod.string().trim().min(1).max(120), parent: zod.string() })

/** Make a folder, or rename and move one. The same two questions either way. */
export const MediaFolderForm = () => {
  const { t } = useTranslation()
  const { folderId } = useParams()
  const { folders, isPending, isError, error } = useMediaFolders()
  const folder = folders.find((f) => f.id === folderId)

  if (isError) throw error

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading>{folderId ? t("partner.media.editFolder") : t("partner.media.newFolder")}</Heading>
        </RouteDrawer.Title>
      </RouteDrawer.Header>
      {isPending ? (
        <FormSkeleton fields={2} />
      ) : folderId && !folder ? (
        <RouteDrawer.Body>{t("partner.media.folderGone")}</RouteDrawer.Body>
      ) : (
        <FolderForm folders={folders} folder={folder} />
      )}
    </RouteDrawer>
  )
}

const FolderForm = ({ folders, folder }: { folders: MediaFolder[]; folder?: MediaFolder }) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const [params] = useSearchParams()
  const inside = folder ? folder.parent_folder_id : params.get("folder")
  const destinations = folderDestinations(folders, folder?.id)

  const form = useForm<zod.infer<typeof schema>>({
    defaultValues: {
      name: folder?.name ?? "",
      parent: destinations.some((d) => d.value === inside) ? inside! : TOP,
    },
    resolver: zodResolver(schema),
  })
  const create = useCreateMediaFolder()
  const update = useUpdateMediaFolder(folder?.id ?? "")

  const submit = form.handleSubmit(({ name, parent }) => {
    const body = { name, parent_folder_id: parent === TOP ? null : parent }
    const after = {
      onSuccess: () => {
        toast.success(folder ? t("partner.media.folderSaved") : t("partner.media.folderMade"))
        handleSuccess()
      },
      onError: (e: Error) => {
        toast.error(e.message)
      },
    }
    if (folder) update.mutate(body, after)
    else create.mutate(body, after)
  })

  return (
    <RouteDrawer.Form form={form}>
      <KeyboundForm onSubmit={submit} className="flex flex-1 flex-col overflow-hidden">
        <RouteDrawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          <Form.Field
            control={form.control}
            name="name"
            render={({ field }) => (
              <Form.Item>
                <Form.Label>{t("partner.media.folderName")}</Form.Label>
                <Form.Control>
                  <Input {...field} autoFocus maxLength={120} />
                </Form.Control>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />
          {destinations.length > 0 && (
            <Form.Field
              control={form.control}
              name="parent"
              render={({ field: { ref, onChange, ...field } }) => (
                <Form.Item>
                  <Form.Label>{t("partner.media.insideFolder")}</Form.Label>
                  {/* The label names the button people press, not the wrapper. */}
                  <Select {...field} onValueChange={onChange}>
                    <Form.Control>
                      <Select.Trigger ref={ref}>
                        <Select.Value />
                      </Select.Trigger>
                    </Form.Control>
                    <Select.Content>
                      <Select.Item value={TOP}>{t("partner.media.noFolder")}</Select.Item>
                      {destinations.map((d) => (
                        <Select.Item key={d.value} value={d.value}>
                          {d.label}
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select>
                </Form.Item>
              )}
            />
          )}
        </RouteDrawer.Body>
        <RouteDrawer.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <RouteDrawer.Close asChild>
              <Button size="small" variant="secondary">
                {t("actions.cancel")}
              </Button>
            </RouteDrawer.Close>
            <Button size="small" type="submit" isLoading={create.isPending || update.isPending}>
              {t("actions.save")}
            </Button>
          </div>
        </RouteDrawer.Footer>
      </KeyboundForm>
    </RouteDrawer.Form>
  )
}
