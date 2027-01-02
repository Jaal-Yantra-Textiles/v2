/**
 * Which integration spec files may share ONE running app
 * (integration-tests/shared-app/group.spec.ts), and which need their own.
 *
 * The rule reads the file and the test helpers it imports. Doubt means its own
 * app: a wrong "own" costs a boot, a wrong "shared" can spoil a neighbour.
 */
const fs = require('fs');
const path = require('path');

const BACKEND_ROOT = path.join(__dirname, '..');
const OWN_APP_LIST = path.join(BACKEND_ROOT, 'integration-tests/shared-app/own-app.txt');

// What one file could leave behind for the next, or needs before the app starts.
const NEEDS_OWN_APP = [
  ['starts its own app', /\bmedusaIntegrationTestRunner\b/],
  ['mocks', /\bjest\s*\.\s*(mock|unmock|doMock|dontMock|setMock|spyOn|fn|replaceProperty|useFakeTimers|isolateModules|isolateModulesAsync|resetModules|retryTimes)\b/],
  ['uses env', /\bprocess\.env\b/],
  ['replaces a global', /\bglobalThis\b|\bglobal\s*[.[]|\bfetch\s*=[^=]|\bglobal as any\b/],
  ['handles the database itself', /\bdbUtils\b/],
  ['changes the shared client', /\bapi\.defaults\b|\binterceptors\b/],
];

const SETUP = /(^|\/)shared-test-setup$/;

function readHelperImports(source, fromFile) {
  const found = [];
  for (const m of source.matchAll(/(?:from\s+|require\(\s*|import\(\s*|import\s+)["'](\.{1,2}\/[^"']+)["']/g)) {
    if (SETUP.test(m[1])) continue;
    const base = path.resolve(path.dirname(fromFile), m[1]);
    const file = [base, `${base}.ts`, `${base}.js`, path.join(base, 'index.ts')].find(
      (f) => fs.existsSync(f) && fs.statSync(f).isFile()
    );
    // Only test code: the app's own source is the same for every spec.
    if (file && file.startsWith(path.join(BACKEND_ROOT, 'integration-tests') + path.sep)) found.push(file);
  }
  return found;
}

function ownAppList(file = OWN_APP_LIST) {
  if (!fs.existsSync(file)) return new Set();
  return new Set(
    fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .map((line) => line.replace(/#.*/, '').trim())
      .filter(Boolean)
  );
}

/** Why `spec` (relative to apps/backend) needs its own app, or null. */
function needsOwnApp(spec, { listed = ownAppList() } = {}) {
  if (listed.has(spec)) return 'listed in own-app.txt';
  // exercised-files-recorder.js records per scenario FILE, so they stay files.
  if (/-scenario\.spec\.ts$/.test(spec)) return 'scenario spec';
  const first = path.join(BACKEND_ROOT, spec);
  if (!/\bsetupSharedTestSuite\s*\(/.test(fs.readFileSync(first, 'utf8'))) return 'no shared setup';
  const seen = new Set();
  const queue = [first];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const source = fs.readFileSync(file, 'utf8');
    const hit = NEEDS_OWN_APP.find(([, pattern]) => pattern.test(source));
    if (hit) return file === first ? hit[0] : `${hit[0]} (${path.basename(file)})`;
    queue.push(...readHelperImports(source, file));
  }
  return null;
}

function splitSpecs(specs, options) {
  const shared = [];
  const own = [];
  for (const spec of specs) {
    const reason = needsOwnApp(spec, options);
    if (reason) own.push({ spec, reason });
    else shared.push(spec);
  }
  return { shared, own };
}

module.exports = { needsOwnApp, splitSpecs, ownAppList, NEEDS_OWN_APP };

if (require.main === module) {
  const { findSpecFiles } = { findSpecFiles: (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.spec.ts')).map((f) => path.relative(BACKEND_ROOT, path.join(dir, f))) };
  const { shared, own } = splitSpecs(findSpecFiles(path.join(BACKEND_ROOT, 'integration-tests/http')).sort());
  const why = {};
  for (const o of own) why[o.reason] = (why[o.reason] || 0) + 1;
  console.log(process.argv.includes('--list') ? shared.join('\n') : { shared: shared.length, own: own.length, why });
}
