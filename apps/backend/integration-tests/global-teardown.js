// Global teardown for shared test environment
const { resetSharedTestEnvironment } = require('./shared-test-environment');

console.log('Tearing down shared test environment...');

module.exports = async () => {
  // This runs once after all tests
  // Clean up any global resources
  resetSharedTestEnvironment();

  // The base copy goes with the run that made it. run-batched-tests.js drops
  // its own, after the last batch.
  if (process.env.TEST_DB_BASE_OWNED === '1') {
    await require('./one-database')
      .dropDatabases(process.env.TEST_DB_BASE)
      .catch((e) => console.warn(`test base database not dropped: ${e.message}`));
  }

  // The CRM store is in memory now (#1648) and writes nothing. This sweep stays
  // only to clear the per-run directories older checkouts left behind; it is a
  // no-op on a machine that has only ever run the in-memory store.
  const os = require('node:os');
  const path = require('node:path');
  for (const name of require('node:fs').readdirSync(os.tmpdir())) {
    if (!name.startsWith('jyt-crm-store-')) continue;
    try {
      require('node:fs').rmSync(path.join(os.tmpdir(), name), {
        recursive: true,
        force: true,
      });
    } catch {
      // Tidiness only — never fail a green run over a leftover directory.
    }
  }

  console.log('Global teardown complete');
};
