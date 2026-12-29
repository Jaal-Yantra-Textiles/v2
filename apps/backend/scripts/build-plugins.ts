/**
 * Writes the JYT Partner plugin's skills from the partner recipes.
 *
 *   pnpm --filter @jyt/backend plugins:build
 *
 * The skills folder is generated whole: a skill that is no longer in
 * `src/lib/plugin-skills.ts` is removed. Everything else under `plugins/` is
 * written by hand.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

import { renderPartnerPluginSkills } from "../src/lib/plugin-skills"

const out = resolve(__dirname, "../../../plugins/jyt-partner/skills")

rmSync(out, { recursive: true, force: true })
const files = renderPartnerPluginSkills()
for (const [path, content] of Object.entries(files)) {
  const target = join(out, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, content)
}
console.log(`Wrote ${Object.keys(files).length} files to ${out}`)
