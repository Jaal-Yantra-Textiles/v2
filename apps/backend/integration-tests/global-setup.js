// Global setup for shared test environment
console.log('Setting up shared test environment...');

/**
 * The embedded CRM store is IN MEMORY, one per worker process (#1648) — set in
 * setup.js, which runs in each worker. Nothing is written to disk, so there is
 * no path for globalTeardown to clean up any more.
 */
process.env.CRM_HYPERBEE_STORE = process.env.CRM_HYPERBEE_STORE || ":memory:";

module.exports = async () => {
  // This runs once before all tests
  // We can initialize any global resources here if needed
  // Names only: the first spec file builds the base (one-database.js).
  process.env.TEST_DB_NAME = process.env.TEST_DB_NAME || `jyt-test-${process.pid}`;
  if (!process.env.TEST_DB_BASE) {
    process.env.TEST_DB_BASE = `jyt-test-base-${process.pid}`;
    process.env.TEST_DB_BASE_OWNED = '1';
  }
  console.log('Global setup complete');
};
