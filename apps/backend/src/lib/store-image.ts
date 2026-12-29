/**
 * The newest image checked for dedicated servers: the tag `store-stable-arm64`
 * that build-arm64.yml moves only after that image ran as a store. The build
 * is read from the image itself (public registry, no login), so this can never
 * say a version is ready that is not.
 *
 * Null when it cannot be read (no such tag yet, registry down): the screens
 * then say "not known".
 */
import { cleanBuildInfo, type BuildInfo } from "./build-info"

const IMAGE = "jaal-yantra-textiles/v2"
const TAG = "store-stable-arm64"
const KEEP_MS = 10 * 60 * 1000
const KEEP_FAILED_MS = 60 * 1000
const TIMEOUT_MS = 4000

const INDEX = "application/vnd.oci.image.index.v1+json"
const MANIFEST = "application/vnd.oci.image.manifest.v1+json"
const DOCKER_INDEX = "application/vnd.docker.distribution.manifest.list.v2+json"
const DOCKER_MANIFEST = "application/vnd.docker.distribution.manifest.v2+json"

export type FetchJson = (url: string, headers: Record<string, string>) => Promise<any>

const fetchJson: FetchJson = async (url, headers) => {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`${res.status}`)
  return res.json()
}

const registry = () => (process.env.JYT_STORE_IMAGE_REGISTRY || "https://ghcr.io").replace(/\/+$/, "")

export async function readStoreImage(get: FetchJson = fetchJson): Promise<BuildInfo | null> {
  const base = registry()
  const { token } = await get(`${base}/token?scope=repository:${IMAGE}:pull`, {})
  const headers = {
    authorization: `Bearer ${token}`,
    accept: [INDEX, MANIFEST, DOCKER_INDEX, DOCKER_MANIFEST].join(", "),
  }
  let manifest = await get(`${base}/v2/${IMAGE}/manifests/${TAG}`, headers)
  if (Array.isArray(manifest?.manifests)) {
    const arm = manifest.manifests.find((m: any) => m?.platform?.architecture === "arm64")
    if (!arm?.digest) return null
    manifest = await get(`${base}/v2/${IMAGE}/manifests/${arm.digest}`, headers)
  }
  if (!manifest?.config?.digest) return null
  const config = await get(`${base}/v2/${IMAGE}/blobs/${manifest.config.digest}`, headers)
  const env = Object.fromEntries(
    ((config?.config?.Env ?? []) as string[]).map((line) => {
      const at = line.indexOf("=")
      return [line.slice(0, at), line.slice(at + 1)]
    })
  )
  const build = cleanBuildInfo({ commit: env.JYT_BUILD_COMMIT, built_at: env.JYT_BUILD_TIME })
  return build.commit ? build : null
}

let kept: { value: BuildInfo | null; until: number } | null = null
let asking: Promise<BuildInfo | null> | null = null
/** Tests only. */
export const __resetStoreImage = () => {
  kept = null
  asking = null
}

/** The above, asked at most once per ten minutes. Never throws. */
export function latestStoreImage(get?: FetchJson, now = Date.now()): Promise<BuildInfo | null> {
  if (kept && kept.until > now) return Promise.resolve(kept.value)
  asking ??= readStoreImage(get)
    .catch(() => null)
    .then((value) => {
      kept = { value, until: now + (value ? KEEP_MS : KEEP_FAILED_MS) }
      asking = null
      return value
    })
  return asking
}
