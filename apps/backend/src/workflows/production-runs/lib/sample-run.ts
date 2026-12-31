/**
 * PURE: is this run a producer's SAMPLE, made from a maker's estimate?
 *
 * Its pieces are for looking at, not for sale: they make no product, are not
 * put into stock, and moving them between warehouses moves no stock. Both runs
 * of the job count (the maker's and the producer's above it). Our own sample
 * runs, which carry no estimate request, keep working as they do.
 */
export const isEstimateSampleRun = (
  run: { run_type?: string | null; metadata?: any } | null | undefined
): boolean => run?.run_type === "sample" && !!run.metadata?.design_inquiry_id

export const SAMPLE_NOT_FOR_STOCK = "these are sample pieces for a producer: they are not made into a product or put into stock"
