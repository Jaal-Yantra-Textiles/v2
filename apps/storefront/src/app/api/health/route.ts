// Liveness for the self-hosted origin. The auto-deployer and the Docker
// healthcheck poll it; it touches nothing else.
export const dynamic = "force-dynamic"

export function GET() {
  return Response.json({ ok: true, sha: process.env.GIT_SHA ?? "unknown" })
}
