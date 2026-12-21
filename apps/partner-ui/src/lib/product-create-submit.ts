/**
 * Product create: the save itself (upload photos, build the payload, create),
 * written so it can NEVER end silently.
 *
 * Before this, three things could leave a partner on the last step with
 * nothing on screen and nothing sent:
 *
 * 1. The photo upload showed no sign of running. The buttons only went busy
 *    for the create call that comes AFTER it, so a large photo on a slow line
 *    looked like a dead Publish button for as long as the upload took.
 * 2. A second press during that wait started a second upload and a second
 *    create.
 * 3. Anything thrown between the upload and the create call rejected inside
 *    react-hook-form's `handleSubmit`, which shows nothing.
 *
 * PURE apart from the callbacks it is handed, so it is tested without React.
 */

export type SubmitStage = "upload" | "prepare" | "create" | "finish"

export type RunCreateSubmitInput<TFile, TPayload, TResult> = {
  /** Uploads the photos. Omit when there are none. */
  upload?: () => Promise<TFile[]>
  /** Builds the create payload from the uploaded files. May throw. */
  build: (files: TFile[]) => TPayload
  create: (payload: TPayload) => Promise<TResult>
  /** Runs after a successful create (toast, follow-up saves, navigation). */
  finish?: (result: TResult) => Promise<void> | void
  /** The stage now running, or null when the save has ended either way. */
  onStage?: (stage: SubmitStage | null) => void
  /** Every failure lands here, with the stage it happened in. */
  onError: (stage: SubmitStage, error: unknown) => void
}

/**
 * Runs the save. Never rejects: a failure at any stage is reported through
 * `onError` and the returned promise resolves to `undefined`.
 */
export const runCreateSubmit = async <TFile, TPayload, TResult>({
  upload,
  build,
  create,
  finish,
  onStage,
  onError,
}: RunCreateSubmitInput<TFile, TPayload, TResult>): Promise<
  TResult | undefined
> => {
  let stage: SubmitStage = "upload"
  const enter = (next: SubmitStage) => {
    stage = next
    onStage?.(next)
  }

  try {
    let files: TFile[] = []
    if (upload) {
      enter("upload")
      files = await upload()
    }

    enter("prepare")
    const payload = build(files)

    enter("create")
    const result = await create(payload)

    if (finish) {
      enter("finish")
      await finish(result)
    }
    return result
  } catch (error) {
    try {
      onError(stage, error)
    } catch {
      // Reporting must not turn a reported failure back into a silent one.
    }
    return undefined
  } finally {
    onStage?.(null)
  }
}

/**
 * One save at a time. While a run is in flight a second call does nothing and
 * resolves to `false`, so an impatient second press cannot upload and create
 * twice.
 */
export const createSingleFlight = () => {
  let busy = false
  return async (run: () => Promise<unknown>): Promise<boolean> => {
    if (busy) {
      return false
    }
    busy = true
    try {
      await run()
      return true
    } finally {
      busy = false
    }
  }
}

/**
 * Sends the items one after another, in order, and reports how many are done.
 * One photo per request keeps each request small and lets the form count
 * ("photo 2 of 5"). The first failure stops the rest and rejects.
 */
export const uploadOneByOne = async <TItem, TFile>(
  items: TItem[],
  send: (item: TItem) => Promise<TFile[]>,
  onProgress?: (done: number, total: number) => void
): Promise<TFile[]> => {
  const out: TFile[] = []
  onProgress?.(0, items.length)
  for (let i = 0; i < items.length; i++) {
    out.push(...(await send(items[i])))
    onProgress?.(i + 1, items.length)
  }
  return out
}
