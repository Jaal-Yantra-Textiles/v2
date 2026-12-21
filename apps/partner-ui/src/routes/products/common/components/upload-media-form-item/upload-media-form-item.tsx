import { useCallback } from "react"
import { UseFormReturn } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { z } from "@medusajs/framework/zod"
import {
  FileType,
  FileUpload,
  RejectedFile,
} from "../../../../../components/common/file-upload"
import { Form } from "../../../../../components/common/form"
import {
  SHRINKABLE_PICK_LIMIT_BYTES,
  pickLimitFor,
} from "../../../../../lib/compress-image"
import { MediaSchema } from "../../../product-create/constants"
import {
  EditProductMediaSchemaType,
  ProductCreateSchemaType,
} from "../../../product-create/types"

type Media = z.infer<typeof MediaSchema>

const SUPPORTED_FORMATS = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/svg+xml",
]

/**
 * An iPhone HEIC photo. Only Safari can show one, so a shop page would show a
 * broken picture to most buyers. It is refused when it is picked, in plain
 * words, not accepted and then broken in the shop. (With HEIC off the accept
 * list, an iPhone hands the browser a JPEG instead.)
 */
const isHeic = (file?: File) =>
  /^image\/hei[cf]/i.test(file?.type ?? "") ||
  /\.hei[cf]$/i.test(file?.name ?? "")

const SUPPORTED_FORMATS_FILE_EXTENSIONS = [
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
  ".svg",
]

export const UploadMediaFormItem = ({
  form,
  append,
  showHint = true,
  shrinksPhotos = false,
}: {
  form:
    | UseFormReturn<ProductCreateSchemaType>
    | UseFormReturn<EditProductMediaSchemaType>
  append: (value: Media) => void
  showHint?: boolean
  /**
   * The form makes photos smaller before it uploads them (product create).
   * A big phone JPEG may then be picked: it ends up far under the 10 MB limit.
   */
  shrinksPhotos?: boolean
}) => {
  const { t } = useTranslation()

  const hasInvalidFiles = useCallback(
    (fileList: FileType[] = [], rejectedFiles: RejectedFile[] = []) => {
      const invalidFile = fileList.find(
        (f) => !SUPPORTED_FORMATS.includes(f?.file?.type)
      )

      let hasInvalidFile = false;

      const heic = fileList.find((f) => isHeic(f?.file))
      if (heic) {
        form.setError("media", {
          type: "invalid_file",
          message: t("products.media.heicNotSupported", {
            name: heic.file.name,
          }),
        })

        return true
      }

      if (invalidFile) {
        form.setError("media", {
          type: "invalid_file",
          message: t("products.media.invalidFileType", {
            name: invalidFile.file.name,
            types: SUPPORTED_FORMATS_FILE_EXTENSIONS.join(", "),
          }),
        })

        hasInvalidFile = true;
      }

      // With shrinking on, the picker lets files through up to the larger
      // limit; a file that will NOT be shrunk still has to fit in 10 MB.
      const tooLargeUnshrunk = shrinksPhotos
        ? fileList
            .filter((f) => f.file.size > pickLimitFor(f.file))
            .map((f) => ({ file: f.file, reason: "size" as const }))
        : []
      const fileSizeRejections = [
        ...rejectedFiles.filter((f) => f?.reason === "size"),
        ...tooLargeUnshrunk,
      ]

      if (fileSizeRejections.length) {
        const fileNames = "\n" + fileSizeRejections.slice(0, 5).map((f) => f.file.name).join("\n")
        form.setError("media", {
          type: "file_too_large",
          message: t("products.media.fileTooLarge", {
            name: fileNames,
            size: "10MB",
          }),
        })

        hasInvalidFile = true;
      }

      return hasInvalidFile;
    },
    [form, t, shrinksPhotos]
  )

  const onUploaded = useCallback(
    (files: FileType[] = [], rejectedFiles: RejectedFile[] = []) => {
      form.clearErrors("media")
      if (hasInvalidFiles(files, rejectedFiles)) {
        return
      }

      files?.forEach((f) => append({ ...f, isThumbnail: false }))
    },
    [form, append, hasInvalidFiles]
  )

  return (
    <Form.Field
      control={
        form.control as UseFormReturn<EditProductMediaSchemaType>["control"]
      }
      name="media"
      render={() => {
        return (
          <Form.Item>
            <div className="flex flex-col gap-y-2">
              <div className="flex flex-col gap-y-1">
                <Form.Label optional>{t("products.media.label")}</Form.Label>
                {showHint && (
                  <Form.Hint>{t("products.media.editHint")}</Form.Hint>
                )}
              </div>
              <Form.Control>
                <FileUpload
                  label={t("products.media.uploadImagesLabel")}
                  hint={t("products.media.uploadImagesHint")}
                  hasError={!!form.formState.errors.media}
                  formats={SUPPORTED_FORMATS}
                  maxFileSize={
                    shrinksPhotos ? SHRINKABLE_PICK_LIMIT_BYTES : undefined
                  }
                  onUploaded={onUploaded}
                />
              </Form.Control>
              <Form.ErrorMessage className="whitespace-pre-line" />
            </div>
          </Form.Item>
        )
      }}
    />
  )
}
