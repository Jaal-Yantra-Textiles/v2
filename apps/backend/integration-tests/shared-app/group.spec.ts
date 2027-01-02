import path from "path"

import {
  joinSharedApp,
  setupSharedTestSuite,
} from "../http/shared-test-setup"

/**
 * Many spec files on ONE running app (scripts/shared-app-files.js says which).
 *
 * Jest gives every test file its own module registry, so every spec file boots
 * its own app, and that boot is most of the suite's time. This file is the one
 * jest sees; it loads the files named in SHARED_APP_SPECS (space or newline
 * separated, relative to apps/backend) into its own registry, so they share
 * its app. Each file still starts from the database as the app left it after
 * booting, and each test from its file's beforeAll state, as when run alone.
 *
 * NOT reset between files: anything the app keeps in memory.
 * A file that mocks a module or sets env the app reads at boot does not belong
 * here. SHARED_APP_SEED=<number> shuffles the files, to expose order effects.
 */
const { group } = require("../one-database")

const files = (process.env.SHARED_APP_SPECS || "").split(/\s+/).filter(Boolean)

const seed = Number(process.env.SHARED_APP_SEED || 0)
if (seed) {
  let state = seed
  const random = () => {
    state = (state * 48271) % 2147483647
    return state / 2147483647
  }
  for (let i = files.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[files[i], files[j]] = [files[j], files[i]]
  }
}

if (!files.length) {
  throw new Error("SHARED_APP_SPECS names no spec file")
}

const database = process.env.TEST_DB_NAME as string

setupSharedTestSuite(({ getContainer }) => {
  beforeAll(() => group.saveClean(database))
  afterAll(() => group.end(database))

  files.forEach((file, index) => {
    describe(file, () => {
      // Registered before the file's own hooks, so they run on a clean database.
      beforeAll(async () => {
        await group.startFile(database, index === 0)
        // The copy holds old heartbeats (see markWorkflowWorkersAlive in
        // @medusajs/test-utils).
        await getContainer()
          .resolve("workflows", { allowUnregistered: true })
          ?.refreshWorkerHeartbeats?.()
      })
      joinSharedApp(() => require(path.resolve(__dirname, "../..", file)))
    })
  })
})

// After the files: each may set its own, and the last one would win for all.
jest.setTimeout(180000)
