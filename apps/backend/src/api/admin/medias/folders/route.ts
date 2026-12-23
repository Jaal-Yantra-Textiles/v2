
/**
 * GET handler for listing media folders (lightweight payload for dropdowns).
 *
 * Fetches up to 1000 folders using the internal listFolderWorkflow and returns a
 * compact representation suitable for UI dropdowns. The handler selects only
 * the fields: `id`, `name`, `path`, `level`, and `parent_folder_id`.
 *
 * Route: GET /admin/medias/folders
 *
 * @remarks
 * - Uses the request scope (req.scope) to run the `listFolderWorkflow`.
 * - Returns an object with `folders` (array) and `count` (total available).
 *
 * @param req - MedusaRequest: express-like request with scoped container and auth context.
 * @param res - MedusaResponse: express-like response used to send JSON output.
 *
 * @returns A Promise that resolves when the response has been sent (void).
 *
 * @throws {MedusaError} MedusaError.Types.UNEXPECTED_STATE when folder listing fails.
 *
 * @example
 * // Browser / frontend example (fetch)
 * fetch("/admin/medias/folders", {
 *   method: "GET",
 *   headers: { "Content-Type": "application/json" },
 *   credentials: "include" // if auth cookies are required
 * })
 *   .then(res => res.json())
 *   .then(({ folders, count }) => {
 *     // folders: Array<{ id: string, name: string, path: string, level: number, parent_folder_id?: string }>
 *     console.log("folders", folders);
 *     console.log("total count", count);
 *   })
 *   .catch(err => console.error("Failed to load folders", err));
 *
 * @example
 * // Expected JSON response shape
 * {
 *   "folders": [
 *     { "id": "fld_1", "name": "Images", "path": "Images", "level": 0, "parent_folder_id": null },
 *     { "id": "fld_2", "name": "Products", "path": "Images/Products", "level": 1, "parent_folder_id": "fld_1" }
 *   ],
 *   "count": 2
 * }
 *
 * @public
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { listFolderWorkflow } from "../../../../workflows/media/list-folder";
import { MEDIA_MODULE } from "../../../../modules/media";

/** PURE: a whole number from a query string inside [min, max], else the fallback. */
export const pageNumber = (v: unknown, fallback: number, min: number, max: number): number => {
  const n = typeof v === "string" && /^\d+$/.test(v) ? parseInt(v, 10) : NaN
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

/**
 * GET /admin/medias/folders
 * List all folders (lightweight for dropdowns)
 *
 * With no query it answers as it always has: every folder (up to 1000). To
 * FIND a folder: `q` (matches the name), `limit` (1-1000), `offset`, and
 * `with_counts=true` to add `file_count` per folder (pages of up to 100 only;
 * one count per folder, so it is not done for the whole-list dropdown call).
 */
export const GET = async (
  req: MedusaRequest,
  res: MedusaResponse
) => {
  const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const query = (req.query ?? {}) as Record<string, unknown>
    const q = typeof query.q === "string" ? query.q.trim() : ""
    const take = pageNumber(query.limit, 1000, 1, 1000) // default: all folders for the dropdown
    const skip = pageNumber(query.offset, 0, 0, 1000000)
    const { result } = await listFolderWorkflow(req.scope).run({
      input: {
        filters: q ? { q } : {},
        config: {
          select: ["id", "name", "slug", "path", "level", "parent_folder_id"],
          take,
          skip,
        },
      },
    });

    let folders: any[] = result[0] || [];

    if (String(query.with_counts ?? "") === "true" && folders.length <= 100) {
      const media: any = req.scope.resolve(MEDIA_MODULE)
      folders = await Promise.all(
        folders.map(async (f) => {
          const [, file_count] = await media.listAndCountMediaFiles({ folder_id: f.id }, { select: ["id"], take: 1 })
          return { ...f, file_count }
        })
      )
    }

    res.status(200).json({
      folders,
      count: result[1] || folders.length,
      limit: take,
      offset: skip,
    });
  } catch (error) {
    logger.error(`Error listing folders: ${error}`, error);
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "Failed to list folders"
    );
  }
};
