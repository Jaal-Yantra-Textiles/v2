/**
 * One test database, migrated once.
 *
 * `medusaIntegrationTestRunner` gives every spec FILE a brand-new database and
 * runs every migration and link sync on it before the app starts. That grew
 * past the 90s hook limit on a slow CI runner (nightly of 2027-01-02: 129 red
 * files). The timed-out hook tears the database down while the app is still
 * booting, which then prints thousands of "Unable to acquire a connection"
 * lines: knex's message for a pool that was already closed, not a full one.
 *
 * Here the first file of a run migrates as before and its database is kept as
 * a BASE copy, taken before the app starts (so it holds schema only, nothing a
 * spec's own env or boot wrote). Every later file reuses ONE database name,
 * reset from the base. Resetting between tests is unchanged.
 *
 *   TEST_DB_NAME  the database the specs run on
 *   TEST_DB_BASE  the migrated copy it is reset from
 *
 * global-setup.js names both per jest run, so runs side by side never share a
 * database and a base can never outlive the migrations it was built from.
 * run-batched-tests.js names the base itself so that its batches share it.
 * Switch it off: TEST_ONE_DB=off.
 */

const TIMING = process.env.TEST_DB_TIMING === "1"

const enabled = () =>
  process.env.TEST_ONE_DB !== "off" && Boolean(process.env.TEST_DB_BASE)

const credentials = () => ({
  host: process.env.DB_HOST ?? "localhost",
  port: parseInt(process.env.DB_PORT ?? "5432"),
  user: process.env.DB_USERNAME ?? "postgres",
  password: process.env.DB_PASSWORD || undefined,
  database: process.env.DB_WAITINGROOM_DATABASE ?? "postgres",
})

async function withAdminClient(run) {
  const { Client } = require("@medusajs/framework/pg")
  const client = new Client(credentials())
  await client.connect()
  try {
    return await run(client)
  } finally {
    await client.end()
  }
}

const databaseExists = (name) =>
  withAdminClient(async (client) => {
    const { rowCount } = await client.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [name]
    )
    return rowCount > 0
  })

async function timed(label, run) {
  const start = Date.now()
  try {
    return await run()
  } finally {
    if (TIMING) {
      process.stderr.write(`[test-db] ${label}: ${Date.now() - start}ms\n`)
    }
  }
}

/**
 * Several spec files on one running app (integration-tests/shared-app).
 * `clean` is a copy of the database as the app left it after starting.
 */
const group = {
  snapshotNext: false,
  async saveClean(databaseName) {
    await copyDatabase(databaseName, `${databaseName}-clean`)
  },
  async startFile(databaseName, first) {
    if (first) return
    const template = require("@medusajs/test-utils/dist/medusa-test-runner-utils/postgres-template")
    await template.restorePostgresDatabaseFromTemplate({
      databaseName,
      templateName: `${databaseName}-clean`,
    })
    group.snapshotNext = true
  },
  end: (databaseName) => dropDatabases(`${databaseName}-clean`),
}

function copyDatabase(from, to) {
  const template = require("@medusajs/test-utils/dist/medusa-test-runner-utils/postgres-template")
  return template.createPostgresDatabaseTemplate({
    databaseName: from,
    templateName: to,
  })
}

/** Patches the Medusa test runner. Runs in every spec file's own registry. */
function install() {
  if (!enabled() && !TIMING) return

  const database = require("@medusajs/test-utils/dist/database")
  const useDb = require("@medusajs/test-utils/dist/medusa-test-runner-utils/use-db")
  const template = require("@medusajs/test-utils/dist/medusa-test-runner-utils/postgres-template")
  const bootstrap = require("@medusajs/test-utils/dist/medusa-test-runner-utils/bootstrap-app")

  const base = process.env.TEST_DB_BASE
  let current = null
  let fromBase = false

  const { dbTestUtilFactory } = database
  database.dbTestUtilFactory = () => {
    const utils = dbTestUtilFactory()
    const { create, restore, snapshot } = utils
    utils.create = (dbName) =>
      timed("create", async () => {
        current = dbName
        fromBase = enabled() && (await databaseExists(base))
        if (fromBase) {
          // "Template of the base" = drop any leftover, then CREATE DATABASE
          // dbName TEMPLATE base. The runner's own restore needs the target
          // to exist already; the previous file dropped it.
          return template.createPostgresDatabaseTemplate({
            databaseName: base,
            templateName: dbName,
          })
        }
        // A killed run can leave the name behind, half migrated.
        await template.dropPostgresDatabaseTemplate(dbName)
        return create.call(utils, dbName)
      })
    utils.snapshot = (o) => timed("snapshot", () => snapshot.call(utils, o))
    utils.restore = (o) => {
      // Shared app: the runner snapshots only before the first test it sees.
      // The first test of each LATER file must snapshot too, so that file's own
      // beforeAll data is what its tests are reset to.
      if (group.snapshotNext) {
        group.snapshotNext = false
        return utils.snapshot(o)
      }
      return timed("restore", () => restore.call(utils, o))
    }
    return utils
  }

  const { migrateDatabase, syncLinks, migrateSearchIndexes } = useDb
  useDb.migrateDatabase = (...args) =>
    timed(`migrate (from base: ${fromBase})`, async () =>
      // The base already holds every migration of this run's code.
      fromBase ? undefined : migrateDatabase(...args)
    )
  useDb.syncLinks = async (...args) => {
    // The link tables are in the base too, but the planner must still be built:
    // building it is what registers the link modules in this file's registry.
    // Without it the app boots fast and incomplete (link writes fail with
    // "Module to type ... was not found"). Only the comparison with the
    // database is skipped.
    const [appLoader, ...rest] = args
    const loader = fromBase
      ? {
          getLinksExecutionPlanner: async () => {
            await appLoader.getLinksExecutionPlanner()
            return {
              createPlan: async () => [],
              executePlan: async () => undefined,
            }
          },
        }
      : appLoader
    await timed(`links (from base: ${fromBase})`, () =>
      syncLinks(loader, ...rest)
    )
    if (enabled() && !fromBase) {
      await timed("save base", () =>
        template.createPostgresDatabaseTemplate({
          databaseName: current,
          templateName: base,
        })
      )
    }
  }
  useDb.migrateSearchIndexes = (...args) =>
    timed("search indexes", () => migrateSearchIndexes(...args))

  const { startApp } = bootstrap
  bootstrap.startApp = (...args) => timed("start app", () => startApp(...args))
}

async function dropDatabases(...names) {
  await withAdminClient(async (client) => {
    for (const name of names.filter(Boolean)) {
      await client.query(
        `DROP DATABASE IF EXISTS "${name.replace(/"/g, '""')}" WITH (FORCE)`
      )
    }
  })
}

module.exports = { install, dropDatabases, enabled, group }
