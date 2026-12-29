/**
 * Which build this process runs. Baked into the image by build-arm64.yml
 * (Dockerfile `JYT_BUILD_COMMIT`, `JYT_BUILD_TIME`). Null in a build that did
 * not say (local, or an image older than this): never guessed.
 */
export type BuildInfo = { commit: string | null; built_at: string | null }

export const COMMIT_PATTERN = /^[0-9a-f]{7,40}$/

/** PURE: keep only what looks like a commit and a time. */
export function cleanBuildInfo(raw: { commit?: unknown; built_at?: unknown }): BuildInfo {
  const commit = typeof raw.commit === "string" ? raw.commit.trim().toLowerCase() : ""
  const at = typeof raw.built_at === "string" ? Date.parse(raw.built_at.trim()) : NaN
  return {
    commit: COMMIT_PATTERN.test(commit) ? commit : null,
    built_at: Number.isFinite(at) ? new Date(at).toISOString() : null,
  }
}

export const buildInfo = (env: Record<string, string | undefined> = process.env): BuildInfo =>
  cleanBuildInfo({ commit: env.JYT_BUILD_COMMIT, built_at: env.JYT_BUILD_TIME })
