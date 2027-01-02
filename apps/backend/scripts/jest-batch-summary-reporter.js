/**
 * Minimal jest reporter that writes per-batch counts to a file.
 *
 * Exists because `--json --outputFile` cannot be used on this suite: jest's
 * JSON reporter serialises the whole result tree, and a failing HTTP spec
 * carries an axios error whose `req`/`res` reference each other — jest dies
 * with "Converting circular structure to JSON" *after* the tests have run,
 * turning a normal red batch into an unreadable crash and losing the counts.
 *
 * This reporter emits primitives only, so it cannot hit that. It is the input
 * to the zero-test tripwire in run-batched-tests.js (#1187): the gate must
 * prove it executed every file it was handed, not merely exit 0.
 */

const fs = require('fs');
const path = require('path');

const BACKEND_ROOT = path.join(__dirname, '..');
const GROUP_SPEC = path.join(BACKEND_ROOT, 'integration-tests/shared-app/group.spec.ts');

const retriedTests = (tests) =>
  tests.filter((t) => (t.invocations || 1) > 1 || (t.retryReasons || []).length > 0).length;

/**
 * One entry per spec FILE. Files that shared an app ran inside group.spec.ts,
 * which names a describe block after each: they are split out again, so the
 * tripwire still counts files and the pass ledger still learns about each one.
 * A file that left no result has no entry, and the tripwire then fails.
 */
function suitesOf(result) {
  if (result.testFilePath !== GROUP_SPEC) {
    return [
      {
        path: result.testFilePath,
        tests: result.testResults.length,
        failed: result.numFailingTests,
        // For the spec pass ledger (scripts/spec-pass-cache.js): only a file
        // that loaded, passed at least one test, failed none and needed no
        // retry is remembered as a pass.
        passed: result.numPassingTests,
        pending: result.numPendingTests,
        todo: result.numTodoTests,
        retried: retriedTests(result.testResults),
        execError: Boolean(result.testExecError),
      },
    ];
  }
  const byFile = new Map();
  for (const t of result.testResults) {
    const file = t.ancestorTitles.find((title) => title.endsWith('.spec.ts'));
    if (!file) continue;
    byFile.set(file, [...(byFile.get(file) || []), t]);
  }
  return [...byFile].map(([file, tests]) => {
    const count = (...statuses) => tests.filter((t) => statuses.includes(t.status)).length;
    return {
      path: path.join(BACKEND_ROOT, file),
      tests: tests.length,
      failed: count('failed'),
      passed: count('passed'),
      pending: count('pending', 'skipped', 'disabled'),
      todo: count('todo'),
      retried: retriedTests(tests),
      execError: Boolean(result.testExecError),
    };
  });
}

class JestBatchSummaryReporter {
  constructor(globalConfig, options = {}) {
    this._outputFile = options.outputFile || process.env.JEST_BATCH_SUMMARY_FILE;
  }

  onRunComplete(_contexts, results) {
    if (!this._outputFile) {
      return;
    }

    const suites = results.testResults.flatMap(suitesOf);
    const summary = {
      numTotalTests: results.numTotalTests,
      numPassedTests: results.numPassedTests,
      numFailedTests: results.numFailedTests,
      numPendingTests: results.numPendingTests,
      numTotalTestSuites: suites.length,
      numFailedTestSuites: suites.filter((s) => s.failed > 0 || s.execError).length,
      // Relative-ish paths so a failing shard is easy to re-run locally.
      suites,
    };

    try {
      fs.writeFileSync(this._outputFile, JSON.stringify(summary));
    } catch (error) {
      // Never let reporting failure mask the test result — the tripwire will
      // treat a missing summary as a failure anyway, which is the safe default.
      console.error(`[jest-batch-summary-reporter] could not write summary: ${error.message}`);
    }
  }
}

module.exports = JestBatchSummaryReporter;
