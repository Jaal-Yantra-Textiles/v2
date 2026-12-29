import { noteMainBuild } from "../lib/dedicated-server-update"
import { networkOnly } from "../lib/instance-profile"

/** JYT's main server writes down which version it runs: dedicated servers wait for a full day of it. */
export default networkOnly(noteMainBuild)

export const config = {
  name: "note-main-build",
  schedule: "*/10 * * * *",
}
