import { AxiosError, AxiosInstance } from "axios"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils";

// Shared test environment instance
let sharedApi: AxiosInstance | null = null;
let sharedGetContainer: any = null;
let sharedDbUtils: any = null;
let insideSharedApp = false;

/** Spec files loaded inside `load` join the running app instead of booting one. */
export function joinSharedApp(load: () => void) {
  insideSharedApp = true;
  try {
    load();
  } finally {
    insideSharedApp = false;
  }
}

const attachHttpLogging = (api: AxiosInstance) => {
  if (!(api as any).__httpLoggingAttached && api?.interceptors?.response) {
    api.interceptors.response.use(
      (response) => response,
      (error: AxiosError) => {
        const method = error.config?.method?.toUpperCase() ?? "UNKNOWN";
        const url = error.config?.url ?? "unknown-url";
        const status = error.response?.status ?? "NO_RESPONSE";
        const responseData = error.response?.data;
        const responseHeaders = error.response?.headers;
        console.error(
          `[HTTP ERROR] ${method} ${url} -> ${status}`,
          {
            responseData,
            responseHeaders,
          }
        );
        return Promise.reject(error);
      }
    );
    (api as any).__httpLoggingAttached = true;
  }
};

/**
 * Shared test environment setup
 * This must be called synchronously at the top level of test files
 */
export function setupSharedTestSuite(
  testSuite: (env: { api: AxiosInstance; getContainer: any; dbUtils: any }) => void
) {
  // Loaded by shared-app/group.spec.ts: the app is already there, use it.
  if (insideSharedApp) {
    testSuite(getSharedTestEnv());
    return;
  }

  return medusaIntegrationTestRunner({
    // One name for the whole run (integration-tests/one-database.js).
    dbName: process.env.TEST_DB_NAME,
    testSuite: ({ api, getContainer, dbUtils }) => {
      // Store the environment for reuse
      attachHttpLogging(api);
      sharedApi = api;
      sharedGetContainer = getContainer;
      sharedDbUtils = dbUtils;

      // Run the test suite
      testSuite({ api, getContainer, dbUtils });
    }
  });
}

/**
 * Gets the shared test environment
 * This should only be called after setupSharedTestSuite has been called
 */
export function getSharedTestEnv() {
  if (!sharedApi || !sharedGetContainer) {
    throw new Error("Shared test environment not initialized. Make sure setupSharedTestSuite was called first.");
  }

  return { api: sharedApi, getContainer: sharedGetContainer, dbUtils: sharedDbUtils };
}

