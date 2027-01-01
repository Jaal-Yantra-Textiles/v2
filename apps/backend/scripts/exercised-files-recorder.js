/**
 * Records which backend source FUNCTIONS ran while a scenario spec ran, so a
 * pull request can run only the scenario specs that exercise the code it
 * changes (see focused-tests.js, part B).
 *
 * Loaded by jest (setupFilesAfterEnv of the shared integration config) only
 * when SPEC_EXERCISED_FILE names a file, and only acts on `*-scenario.spec.ts`.
 * It uses V8's precise coverage at function granularity: counters are reset
 * when the spec file starts and read when it ends. One JSON line per spec:
 *   { s: <spec file>, files: { <absolute source path>: [<function id>, ...] } }
 * A function id is its start offset in the compiled file, so the ids of two specs of the same commit can
 * be compared (that is how the shared boot is recognised and dropped).
 *
 * It only observes. Any failure here is swallowed: the spec's result must
 * never depend on the recorder.
 */

const fs = require('fs');
const inspector = require('inspector');
const path = require('path');

const STATE = Symbol.for('jyt.exercised-files-recorder');
const SOURCE_ROOT = `${path.resolve(__dirname, '..', 'src')}${path.sep}`;

function post(session, method, params) {
  return new Promise((resolve) => {
    try {
      session.post(method, params || {}, (error, result) => resolve(error ? null : result));
    } catch (error) {
      resolve(null);
    }
  });
}

const outputFile = process.env.SPEC_EXERCISED_FILE;
let testPath = null;
try {
  testPath = expect.getState().testPath || null;
} catch (error) {
  testPath = null;
}

if (outputFile && testPath && /-scenario\.spec\.ts$/.test(testPath)) {
  beforeAll(async () => {
    try {
      if (!inspector[STATE]) {
        const session = new inspector.Session();
        session.connect();
        await post(session, 'Profiler.enable');
        await post(session, 'Profiler.startPreciseCoverage', { callCount: true, detailed: false });
        Object.defineProperty(inspector, STATE, { value: { session }, enumerable: false });
      } else {
        // Reading the counters resets them: drop what ran before this spec.
        await post(inspector[STATE].session, 'Profiler.takePreciseCoverage');
      }
    } catch (error) {
      // No recording for this spec: the selector then always runs it.
    }
  });

  afterAll(async () => {
    try {
      const state = inspector[STATE];
      if (!state) return;
      const taken = await post(state.session, 'Profiler.takePreciseCoverage');
      if (!taken || !Array.isArray(taken.result)) return;
      const files = {};
      for (const script of taken.result) {
        let url = script.url || '';
        if (url.startsWith('file://')) url = require('url').fileURLToPath(url);
        if (!url.startsWith(SOURCE_ROOT)) continue;
        const ids = [];
        for (const fn of script.functions || []) {
          const range = fn.ranges && fn.ranges[0];
          if (range && range.count > 0) ids.push(range.startOffset.toString(36));
        }
        if (ids.length) files[url] = ids;
      }
      fs.appendFileSync(outputFile, `${JSON.stringify({ s: testPath, files })}\n`);
    } catch (error) {
      // Same: never fail a spec over the recording.
    }
  });
}
