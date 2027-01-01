#!/usr/bin/env node

/**
 * Focused test selection: on a pull request, run only the tests the change can
 * affect. Two separate mechanisms, with different guarantees.
 *
 * ── A. Unit specs: traced inputs (exact) ────────────────────────────────────
 * The spec pass ledger (spec-pass-cache.js) skips a spec that already passed on
 * the same inputs. Its old idea of a unit spec's inputs was "every non-spec
 * file in the repository", so any code change re-ran all ~1,200 files. Here a
 * unit spec's inputs are what it really depends on:
 *   1. the spec file,
 *   2. every file it imports, transitively (a static walk: import, export
 *      from, require, import(), jest.mock and friends; tsconfig paths;
 *      workspace packages count as their whole folder),
 *   3. every repository path it READ the last time it passed: files, folder
 *      listings, and paths it looked for and did not find. spec-reads-recorder.js
 *      records these while the spec runs, so a drift guard that reads sources
 *      by path declares its own inputs by running,
 *   4. the runner inputs (lockfile, jest config, setup, shims, the test env
 *      file, the workflow, these scripts, every __mocks__ folder, node major).
 * Same code and the same answer to every file question give the same result,
 * so the skip is as safe as the old one. What cannot be traced always runs:
 *   • a spec with no earlier recorded pass,
 *   • a non-literal require()/import() anywhere in its imports,
 *   • an import that does not resolve to a tracked file,
 *   • anything that starts a process (child_process), seen statically or live.
 * Not traced, exactly as before: the clock, the network, environment
 * variables. The main-push run uses the old coarse rule and the nightly skips
 * nothing; those are the net for that.
 *
 * ── B. Scenario group: what each spec exercised (a heuristic) ───────────────
 * An integration spec boots the whole backend, so its imports say nothing. A
 * static map (spec → URL → route → imports → events → subscribers) was tried
 * and is useless: every scenario spec reaches 1,000+ files. Instead
 * exercised-files-recorder.js records, per scenario spec, which source
 * FUNCTIONS ran (V8 precise coverage). Functions that nearly every spec runs
 * (the boot) are dropped; what is left is "spec → files it really exercised".
 * On a PR a changed money/production file selects only the scenario specs that
 * exercised it. A file that runs no function of its own (a validator: only
 * top-level code) is judged by the files that import it. A file that no spec
 * exercised, directly or through an importer, adds one spec as a boot check
 * (its top-level code runs at boot). A spec with no recording always runs.
 * The whole group still runs when we cannot know:
 *   • there is no recording yet,
 *   • a data model or a migration changed,
 *   • a new file that nothing imports (a new subscriber, route or job is
 *     loaded by its folder),
 *   • a runner input changed, or an off switch is set.
 * This is a HEURISTIC: the recording is from an earlier commit, and code can be
 * reached through a path the last recording did not take. It may select; it is
 * never the only net. The merge run on main runs the whole group, and the
 * nightly runs everything.
 *
 * CommonJS, like spec-pass-cache.js: jest requires it from a unit spec and CI
 * runs it with bare node.
 *
 * CLI:
 *   scenarios --base <sha> [--dir <cache dir>]   stdout: scenario specs to run
 *   failed --summary <file>                      stdout: spec files that failed
 */

const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const FORMAT_VERSION = 1;
const MAX_TRACES_PER_SPEC = 3;
const TRACE_MAX_AGE_DAYS = 30;
const EXERCISED_MAX_AGE_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
const COMPACT_THRESHOLD = 25;
// A function is "boot" when at least this share of the recorded specs ran it.
const COMMON_SHARE = 0.9;
// Below this many recordings nothing is treated as boot (so more is selected).
const COMMON_MIN_SPECS = 10;

const BACKEND = 'apps/backend/';

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

// ───────────────────────────── A. import graph ─────────────────────────────

const JEST_MODULE_CALL_RE =
  /jest\s*\.\s*(?:mock|doMock|unmock|dontMock|requireActual|requireMock|setMock|createMockFromModule)\s*\(\s*(['"`])([^'"`$]+)\1/g;

let typescript = null;
function loadTypescript() {
  if (!typescript) typescript = require('typescript');
  return typescript;
}

/** Comments out, so a `require(name)` in prose is not taken for code. */
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\'"`])\/\/[^\n]*/g, '$1');
}

/**
 * What a source file imports. `specifiers`: every literal module name.
 * `dynamic`: it also has a require()/import() whose target is not a plain
 * string, so the walk cannot know what it loads.
 */
function scanImports(text, ts = loadTypescript()) {
  const specifiers = new Set();
  for (const item of ts.preProcessFile(text, true, true).importedFiles) specifiers.add(item.fileName);
  for (const match of text.matchAll(JEST_MODULE_CALL_RE)) specifiers.add(match[2]);
  const code = stripComments(text);
  const dynamic =
    /(?:^|[^.\w$])(?:require|import)\s*\(\s*(?!['"`)\s])/.test(code) ||
    /(?:^|[^.\w$])(?:require|import)\s*\(\s*`[^`]*\$\{/.test(code) ||
    /\brequire\s*\.\s*resolve\s*\(\s*(?!['"`)\s])/.test(code) ||
    /\bcreateRequire\s*\(/.test(code);
  return { specifiers: [...specifiers].filter(Boolean), dynamic };
}

const RESOLVE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json'];

// Node's own modules (bare, or with the `node:` prefix) are never files.
const NODE_BUILTINS = new Set(require('module').builtinModules);

// Modules that start a process. A spec that can reach one always runs.
const PROCESS_MODULES = new Set(['child_process', 'node:child_process', 'execa', 'cross-spawn', 'worker_threads', 'node:worker_threads']);

/**
 * Where a module name leads.
 *   { files: [...] }       tracked files (every candidate that exists: a superset)
 *   { tree: 'packages/x/' } a workspace package: its whole folder
 *   { external: name }      node_modules or a node built-in (the lockfile covers it)
 *   { unresolved: true }    looks like a repository path but matches no tracked file
 * `ctx`: { has(path), aliases: [{ prefix, target }], workspace: Map name → dir }.
 */
function resolveSpecifier(specifier, fromFile, ctx) {
  const clean = specifier.split('?')[0];
  let base = null;
  if (clean.startsWith('.')) {
    base = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), clean));
    if (base.startsWith('..')) return { unresolved: true };
  } else if (clean.startsWith('/')) {
    return { unresolved: true };
  } else {
    const alias = (ctx.aliases || []).find((a) => clean === a.prefix.replace(/\/$/, '') || clean.startsWith(a.prefix));
    if (alias && fromFile.startsWith(alias.scope || '')) {
      base = path.posix.normalize(alias.target + clean.slice(alias.prefix.length));
    } else {
      const name = clean.startsWith('@') ? clean.split('/').slice(0, 2).join('/') : clean.split('/')[0];
      const dir = ctx.workspace && ctx.workspace.get(name);
      if (dir) return { tree: dir.endsWith('/') ? dir : `${dir}/` };
      return { external: NODE_BUILTINS.has(clean.replace(/^node:/, '')) ? clean : name };
    }
  }
  const bases = [base.replace(/\/$/, '')];
  // `import "./x.js"` written for Node16 resolution, where the file is x.ts.
  const jsLike = base.match(/^(.*)\.[cm]?jsx?$/);
  if (jsLike) bases.push(jsLike[1]);
  const files = new Set();
  for (const candidate of bases) {
    if (ctx.has(candidate)) files.add(candidate);
    for (const ext of RESOLVE_EXTENSIONS) {
      if (ctx.has(candidate + ext)) files.add(candidate + ext);
      if (ctx.has(`${candidate}/index${ext}`)) files.add(`${candidate}/index${ext}`);
    }
  }
  if (!files.size) return { unresolved: true };
  return { files: [...files] };
}

const CODE_FILE_RE = /\.[cm]?[jt]sx?$/;

/**
 * Everything `spec` can load by importing, transitively.
 * `read(path)` returns the file text (or null). Returns
 *   files: Set of tracked files, the spec included,
 *   trees: Set of workspace package folders,
 *   flags: reasons this spec must always run ([] = traceable).
 */
function closureOf(spec, ctx, read, cache = new Map()) {
  const files = new Set([spec]);
  const trees = new Set();
  const flags = new Set();
  const queue = [spec];
  while (queue.length) {
    const file = queue.pop();
    if (!CODE_FILE_RE.test(file)) continue;
    let scanned = cache.get(file);
    if (!scanned) {
      const text = read(file);
      if (text == null) {
        scanned = { resolved: [], dynamic: false, unreadable: true };
      } else {
        const { specifiers, dynamic } = scanImports(text);
        scanned = { resolved: specifiers.map((s) => [s, resolveSpecifier(s, file, ctx)]), dynamic, unreadable: false };
      }
      cache.set(file, scanned);
    }
    if (scanned.unreadable) flags.add(`cannot read ${file}`);
    if (scanned.dynamic) flags.add(`${file} loads a module by a computed name`);
    for (const [specifier, target] of scanned.resolved) {
      if (target.unresolved) flags.add(`${file} imports "${specifier}", which is not a tracked file`);
      else if (target.tree) trees.add(target.tree);
      else if (target.external) {
        if (PROCESS_MODULES.has(target.external)) flags.add(`${file} can start a process (${target.external})`);
      } else {
        for (const dep of target.files) {
          if (!files.has(dep)) {
            files.add(dep);
            queue.push(dep);
          }
        }
      }
    }
  }
  return { files, trees, flags: [...flags].sort() };
}

// ─────────────────────────── A. runner inputs ──────────────────────────────

const RUNNER_INPUT_FILES = new Set([
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  '.npmrc',
  '.nvmrc',
  '.node-version',
  '.github/workflows/test-and-release.yml',
  `${BACKEND}package.json`,
  `${BACKEND}jest.config.js`,
  `${BACKEND}.env.test`,
  `${BACKEND}.swcrc`,
  `${BACKEND}integration-tests/setup.js`,
  `${BACKEND}integration-tests/jest-shared.config.js`,
  `${BACKEND}integration-tests/global-setup.js`,
  `${BACKEND}integration-tests/global-teardown.js`,
  `${BACKEND}integration-tests/shared-test-environment.js`,
  `${BACKEND}integration-tests/shared-test-environment.ts`,
  `${BACKEND}scripts/spec-pass-cache.js`,
  `${BACKEND}scripts/focused-tests.js`,
  `${BACKEND}scripts/spec-reads-recorder.js`,
  `${BACKEND}scripts/exercised-files-recorder.js`,
  `${BACKEND}scripts/jest-batch-summary-reporter.js`,
  `${BACKEND}scripts/run-batched-tests.js`,
]);

/** A file whose change must run everything: it shapes HOW tests run. */
function isRunnerInput(filePath) {
  if (RUNNER_INPUT_FILES.has(filePath)) return true;
  if (/^apps\/backend\/tsconfig[^/]*\.json$/.test(filePath)) return true;
  if (filePath.startsWith(`${BACKEND}test-shims/`)) return true;
  // jest swaps a module for its __mocks__ neighbour without any import.
  if (filePath.startsWith(BACKEND) && filePath.includes('/__mocks__/')) return true;
  return false;
}

/** One hash over every runner input. `entries`: Map path → content hash. */
function runnerHash(entries) {
  const lines = [];
  for (const [filePath, hash] of entries) if (isRunnerInput(filePath)) lines.push(`${filePath}\0${hash}`);
  lines.sort();
  return sha256(lines.join('\n'));
}

function treeHash(prefix, entries) {
  const lines = [];
  for (const [filePath, hash] of entries) if (filePath.startsWith(prefix)) lines.push(`${filePath}\0${hash}`);
  lines.sort();
  return sha256(lines.join('\n'));
}

/**
 * The "code" half of a unit spec's fingerprint: its import closure and the
 * runner inputs. Null when the spec has no hash (it is then never skipped).
 */
function codeKey(spec, closure, entries, runner) {
  const own = entries.get(spec);
  if (!own) return null;
  const files = [...closure.files].sort().map((file) => `${file}\0${entries.get(file) || 'absent'}`);
  const trees = [...closure.trees].sort().map((tree) => `${tree}\0${treeHash(tree, entries)}`);
  return sha256(
    JSON.stringify({
      v: FORMAT_VERSION,
      spec,
      files,
      trees,
      runner: runnerHash(entries),
      node: String(runner.nodeMajor),
      salt: runner.salt || '',
    })
  );
}

// ─────────────────────────── A. recorded reads ─────────────────────────────

const IGNORED_READ = (p) =>
  p === '' ||
  p.startsWith('..') ||
  p.startsWith('.git/') ||
  p === '.git' ||
  p.startsWith('.spec-pass-cache') ||
  /(^|\/)node_modules(\/|$)/.test(p);

/**
 * Turn the recorder's lines for ONE spec into a trace's reads.
 * `lines`: [{ k: 's'|'f'|'d'|'p', p: repo-relative path }]; 's' is the start
 * marker, 'p' means "a process was started". Paths outside the repository and inside node_modules are left
 * out (the lockfile covers those). Returns { files, dirs, trees, spawned }.
 */
function readsFromLines(lines) {
  const files = new Set();
  const dirs = new Set();
  let spawned = false;
  for (const line of lines) {
    if (!line) continue;
    if (line.k === 's') continue;
    if (line.k === 'p') {
      spawned = true;
      continue;
    }
    const p = String(line.p || '').replace(/\/+$/, '');
    if (line.k === 'd') {
      if (p === '' || !IGNORED_READ(p)) dirs.add(p);
    } else if (!IGNORED_READ(p)) {
      files.add(p);
    }
  }
  const compact = compactReads([...files]);
  return { files: compact.files, dirs: [...dirs].sort(), trees: compact.trees, spawned };
}

/**
 * A spec that reads thousands of files would make a huge trace. A folder with
 * `threshold` or more recorded children becomes a "tree": the spec then
 * depends on EVERY tracked file under it (a superset, so still safe).
 */
function compactReads(paths, threshold = COMPACT_THRESHOLD) {
  const files = new Set(paths);
  const trees = new Set();
  for (;;) {
    const children = new Map();
    const bump = (child) => {
      const slash = child.lastIndexOf('/');
      if (slash < 0) return;
      const parent = child.slice(0, slash);
      children.set(parent, (children.get(parent) || 0) + 1);
    };
    files.forEach(bump);
    trees.forEach((tree) => bump(tree.replace(/\/$/, '')));
    let pick = null;
    for (const [dir, count] of children) {
      if (count < threshold) continue;
      if (!pick || dir.split('/').length > pick.split('/').length || (dir.split('/').length === pick.split('/').length && dir < pick)) {
        pick = dir;
      }
    }
    if (!pick) break;
    const prefix = `${pick}/`;
    for (const file of [...files]) if (file.startsWith(prefix)) files.delete(file);
    for (const tree of [...trees]) if (tree.startsWith(prefix)) trees.delete(tree);
    trees.add(prefix);
  }
  return { files: [...files].sort(), trees: [...trees].sort() };
}

/**
 * One hash over the CURRENT state of everything a trace read.
 * `entries`: Map path → hash of tracked (and changed/new) files.
 * `disk(path)`: for a path git does not know: 'absent', 'dir', or a content
 * hash (build output, an ignored file). Defaults to "absent".
 */
function readsHash(reads, entries, disk = () => 'absent') {
  const lines = [];
  for (const file of reads.files || []) lines.push(`f\0${file}\0${entries.get(file) || disk(file)}`);
  for (const dir of reads.dirs || []) {
    const prefix = dir === '' ? '' : `${dir}/`;
    const names = new Set();
    for (const filePath of entries.keys()) {
      if (filePath.startsWith(prefix)) names.add(filePath.slice(prefix.length).split('/')[0]);
    }
    lines.push(`d\0${dir}\0${names.size ? [...names].sort().join('|') : disk(dir)}`);
  }
  for (const tree of reads.trees || []) lines.push(`t\0${tree}\0${treeHash(tree, entries)}`);
  lines.sort();
  return sha256(lines.join('\n'));
}

/** The ledger key of a traced unit spec: its code plus what it read. */
function tracedFingerprint(spec, code, readsDigest) {
  return sha256(JSON.stringify({ v: FORMAT_VERSION, kind: 'traced', spec, code, reads: readsDigest }));
}

function emptyTraces() {
  return { version: FORMAT_VERSION, specs: {} };
}

function freshWithin(dateText, days, now) {
  const at = Date.parse(dateText);
  return Number.isFinite(at) && now - at <= days * DAY_MS;
}

/** Put a new trace first; the same code + reads replaces its older copy. */
function addTrace(traces, spec, trace) {
  const same = (a) => a.code === trace.code && JSON.stringify(a.reads) === JSON.stringify(trace.reads) && (a.opaque || '') === (trace.opaque || '');
  const list = (traces.specs[spec] || []).filter((t) => !same(t));
  list.unshift(trace);
  traces.specs[spec] = list.slice(0, MAX_TRACES_PER_SPEC);
}

function mergeTraces(base, others, now = Date.now()) {
  const merged = emptyTraces();
  for (const source of [base, ...others]) {
    for (const [spec, list] of Object.entries((source && source.specs) || {})) {
      for (const trace of list || []) {
        if (!freshWithin(trace.date, TRACE_MAX_AGE_DAYS, now)) continue;
        (merged.specs[spec] = merged.specs[spec] || []).push(trace);
      }
    }
  }
  for (const [spec, list] of Object.entries(merged.specs)) {
    const seen = new Set();
    merged.specs[spec] = list
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
      .filter((t) => {
        const key = `${t.code}\0${JSON.stringify(t.reads)}\0${t.opaque || ''}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, MAX_TRACES_PER_SPEC);
  }
  return merged;
}

/**
 * Must this unit spec run? `plan`: { own, code, flags } for the spec as it is
 * now. `traces`: its earlier traces, newest first. `hasPass(fingerprint)`: is
 * there a fresh pass of this spec under that key. `readsDigest(reads)`: hash
 * of the current state of a trace's reads.
 * Returns { run, why, kind } where kind groups the reasons for the summary.
 */
function decideUnit({ spec, plan, traces = [], hasPass, readsDigest }) {
  if (!plan || !plan.code) return { run: true, kind: 'unknown', why: 'the spec could not be fingerprinted' };
  if (plan.flags && plan.flags.length) return { run: true, kind: 'always', why: plan.flags[0] };
  if (!traces.length) return { run: true, kind: 'new', why: 'no earlier recorded pass' };
  const matching = traces.filter((t) => t.code === plan.code);
  if (!matching.length) {
    const last = traces[0];
    if (last.own !== plan.own) return { run: true, kind: 'spec', why: 'the spec file changed' };
    if (last.runner !== plan.runner) return { run: true, kind: 'runner', why: 'the test setup changed' };
    return { run: true, kind: 'imports', why: 'a file it imports changed' };
  }
  let sawReads = false;
  for (const trace of matching) {
    if (trace.opaque) return { run: true, kind: 'always', why: trace.opaque };
    if ((trace.reads.files || []).length || (trace.reads.dirs || []).length || (trace.reads.trees || []).length) sawReads = true;
    if (hasPass(tracedFingerprint(spec, plan.code, readsDigest(trace.reads)))) {
      return { run: false, kind: 'skip', why: 'passed before on the same imports and the same files read' };
    }
  }
  return sawReads
    ? { run: true, kind: 'reads', why: 'a file it reads by path changed' }
    : { run: true, kind: 'new', why: 'no earlier recorded pass on this code' };
}

const KIND_LABEL = {
  spec: 'the spec file changed',
  imports: 'a file it imports changed',
  reads: 'a file it reads by path changed',
  runner: 'the test setup changed (lockfile, jest config, workflow, these scripts)',
  new: 'no earlier recorded pass to compare with',
  always: 'cannot be traced, always runs (starts a process, or loads a module by a computed name)',
  unknown: 'could not be fingerprinted',
  off: 'selection is switched off for this run',
};

/** The job-summary text for the unit suite. `decisions`: [{ spec, run, kind }]. */
function unitSummary(decisions, { off = null, mode = 'traced' } = {}) {
  const total = decisions.length;
  const running = decisions.filter((d) => d.run);
  const lines = [`### Unit specs: ${running.length} of ${total} run, ${total - running.length} skipped`];
  if (off) {
    lines.push('', `Selection is off for this run (${off}): everything runs.`);
    return lines.join('\n');
  }
  if (mode !== 'traced') {
    lines.push('', 'Coarse rule on this run (main push): a unit spec is skipped only when no non-spec file in the repository changed.');
    return lines.join('\n');
  }
  const counts = new Map();
  for (const d of running) counts.set(d.kind, (counts.get(d.kind) || 0) + 1);
  lines.push('', '| Why it runs | Spec files |', '| --- | ---: |');
  for (const kind of ['spec', 'imports', 'reads', 'runner', 'new', 'always', 'unknown']) {
    if (counts.get(kind)) lines.push(`| ${KIND_LABEL[kind]} | ${counts.get(kind)} |`);
  }
  lines.push(
    '',
    `Skipped: ${total - running.length} spec file(s) whose own file, every file they import and every file they read by path are unchanged since a recorded pass.`,
    'Run everything: add the `all-tests` label, or put `[all-tests]` in the commit message.'
  );
  return lines.join('\n');
}

// ────────────────────────── B. scenario selection ──────────────────────────

// Keep in step with SCEN_RE in .github/workflows/test-and-release.yml (the main
// push path); focused-tests.unit.spec.ts fails when the two differ.
const SCENARIO_TRIGGER_SOURCE =
  '^(src/workflows/(payment_submissions|production-runs|design-inquiries|whatsapp)/|src/modules/(payment_submissions|production_runs|production_policy|internal_payments|jyt_link|jyt_network)/|src/lib/(dropship|jyt-link|jyt-network|seller-store-settlement)|src/lib/payments/|src/api/partners/(dropship-shipments|payment-submissions)/|src/api/admin/payment-submissions/|src/api/link/|src/subscribers/|integration-tests/helpers/)';
const SCENARIO_TRIGGER_RE = new RegExp(SCENARIO_TRIGGER_SOURCE);

const SCENARIO_SPEC_RE = /^apps\/backend\/integration-tests\/http\/[^/]+-scenario\.spec\.ts$/;

/** Is this changed file "money or production code"? Repo-relative path. */
function isScenarioTrigger(filePath) {
  return filePath.startsWith(BACKEND) && SCENARIO_TRIGGER_RE.test(filePath.slice(BACKEND.length));
}

// Runs when a changed file was exercised by no recorded spec: it proves the app
// still boots with the change (a file's top-level code runs at boot). It is the
// scenario spec of the smoke set on main.
const BOOT_CHECK_SPEC = `${BACKEND}integration-tests/http/shared-store-sales-produce-payout-scenario.spec.ts`;

/** A change no recording can speak for: data shape, not a function that runs. */
function isDataShape(filePath) {
  return /\/(migrations|models)\//.test(filePath);
}

function emptyExercised() {
  return { version: FORMAT_VERSION, specs: {} };
}

function mergeExercised(base, others, now = Date.now()) {
  const merged = emptyExercised();
  for (const source of [base, ...others]) {
    for (const [spec, record] of Object.entries((source && source.specs) || {})) {
      if (!record || !freshWithin(record.date, EXERCISED_MAX_AGE_DAYS, now)) continue;
      const have = merged.specs[spec];
      if (!have || Date.parse(record.date) > Date.parse(have.date)) merged.specs[spec] = record;
    }
  }
  return merged;
}

/**
 * From raw recordings (spec → file → function ids that ran) to
 * spec → Set of files it exercised beyond the boot. A function is boot when at
 * least 90% of the recorded specs ran it (and there are 10+ recordings).
 */
function exercisedFiles(exercised, now = Date.now()) {
  const records = Object.entries((exercised && exercised.specs) || {}).filter(([, r]) => r && freshWithin(r.date, EXERCISED_MAX_AGE_DAYS, now));
  const seenBy = new Map();
  for (const [, record] of records) {
    for (const [file, ids] of Object.entries(record.files || {})) {
      for (const id of ids) {
        const key = `${file}\0${id}`;
        seenBy.set(key, (seenBy.get(key) || 0) + 1);
      }
    }
  }
  const floor = records.length >= COMMON_MIN_SPECS ? Math.ceil(records.length * COMMON_SHARE) : Infinity;
  const out = new Map();
  for (const [spec, record] of records) {
    const files = new Set();
    for (const [file, ids] of Object.entries(record.files || {})) {
      if (ids.some((id) => seenBy.get(`${file}\0${id}`) < floor)) files.add(file);
    }
    out.set(spec, files);
  }
  return out;
}

/**
 * The scenario specs that exercised `file`, or, when none did, those that
 * exercised the nearest files that import it (a file of only top-level code,
 * such as a validator, runs no function of its own: it acts through whoever
 * imports it). Returns { specs, via } where `via` names the importers used.
 */
function usersOf(file, { all, exercised, importersOf, direct = true }) {
  const using = (f) => all.filter((spec) => exercised.has(spec) && exercised.get(spec).has(f));
  if (direct) {
    const own = using(file);
    if (own.length) return { specs: own, via: [] };
  }
  const specs = new Set();
  const via = [];
  const seen = new Set([file]);
  let frontier = [file];
  while (frontier.length) {
    const next = [];
    for (const current of frontier) {
      for (const importer of importersOf(current)) {
        if (seen.has(importer)) continue;
        seen.add(importer);
        const users = using(importer);
        if (users.length) {
          users.forEach((spec) => specs.add(spec));
          via.push(importer);
        } else {
          next.push(importer);
        }
      }
    }
    frontier = next;
  }
  return { specs: [...specs], via, imported: seen.size > 1 };
}

/**
 * Which scenario specs a pull request must run.
 *   changed:        [{ path, status }] against the base ('A' added, 'M', 'D')
 *   scenarioSpecs:  every scenario spec in the tree (repo-relative)
 *   exercised:      Map spec → Set of files (from exercisedFiles), or empty
 *   helperImporters(path): scenario specs that import this test helper
 *   importersOf(path):     source files that import this file (static)
 *   off:            an off-switch reason, or null
 * Returns { specs, whole, why: [lines], perSpec: Map spec → reason }.
 * `whole` names the "cannot know" case that made the whole group run.
 */
function selectScenarios({ changed, scenarioSpecs, exercised = new Map(), helperImporters = () => [], importersOf = () => [], off = null }) {
  const all = [...scenarioSpecs].sort();
  const perSpec = new Map();
  const why = [];
  const whole = (reason) => {
    const map = new Map(all.map((spec) => [spec, reason]));
    return { specs: all, whole: reason, why: [reason], perSpec: map };
  };
  const triggers = changed.filter((c) => isScenarioTrigger(c.path));
  if (!triggers.length) {
    return { specs: [], whole: null, why: ['no money or production code changed: the scenario group is not needed'], perSpec };
  }
  if (off) return whole(`selection is off (${off})`);
  const runnerChange = changed.find((c) => isRunnerInput(c.path));
  if (runnerChange) return whole(`a test-setup file changed (${runnerChange.path})`);
  if (!exercised.size) return whole('there is no recording yet of what each scenario spec exercises');

  const pick = (spec, reason) => {
    if (!perSpec.has(spec)) perSpec.set(spec, reason);
  };
  const short = (file) => file.slice(BACKEND.length);
  for (const { path: file, status } of triggers) {
    if (file.startsWith(`${BACKEND}integration-tests/helpers/`)) {
      // Exact: a helper reaches a spec only by being imported.
      const users = helperImporters(file).filter((spec) => all.includes(spec));
      users.forEach((spec) => pick(spec, `imports the changed helper ${path.posix.basename(file)}`));
      why.push(`${file}: imported by ${users.length} scenario spec(s)`);
      continue;
    }
    if (isDataShape(file)) return whole(`a data model or migration changed (${file})`);
    // A new file has no recording of its own. If something imports it, it acts
    // through that importer; if nothing does (a new subscriber, route or job is
    // loaded by its folder), nothing can say which specs it touches.
    const found = usersOf(file, { all, exercised, importersOf, direct: status !== 'A' });
    if (status === 'A' && !found.imported) return whole(`a new file that nothing imports has no recording (${file})`);
    if (found.specs.length) {
      const through = found.via.length ? `, through ${found.via.slice(0, 3).map(short).join(', ')}${found.via.length > 3 ? ` and ${found.via.length - 3} more` : ''}` : '';
      found.specs.forEach((spec) => pick(spec, found.via.length ? `exercised ${short(found.via[0])}, which imports ${short(file)}` : `exercised ${short(file)} when it last passed`));
      why.push(`${file}: exercised by ${found.specs.length} scenario spec(s)${through}`);
      continue;
    }
    // No recorded spec ran a function of it, or of anything that imports it.
    // Its function bodies cannot reach a scenario spec; its top-level code runs
    // at boot, so one spec runs to prove the app still boots.
    if (!all.includes(BOOT_CHECK_SPEC)) return whole(`no recorded scenario spec ran ${file}, and the boot-check spec is missing`);
    pick(BOOT_CHECK_SPEC, `boot check: no recorded scenario spec ran ${short(file)} or anything that imports it`);
    why.push(`${file}: exercised by no scenario spec; one spec runs as a boot check`);
  }
  // A spec with no recording cannot be ruled out.
  for (const spec of all) {
    if (!exercised.has(spec)) pick(spec, 'has no recording yet');
  }
  return { specs: all.filter((spec) => perSpec.has(spec)), whole: null, why, perSpec };
}

function scenarioSummary(result, total) {
  const lines = [`### Scenario group: ${result.specs.length} of ${total} run`];
  if (result.whole) {
    lines.push('', `The whole group runs: ${result.whole}.`);
    return lines.join('\n');
  }
  if (!result.specs.length) {
    lines.push('', `${result.why.join('; ')}.`);
    return lines.join('\n');
  }
  lines.push(
    '',
    'Picked from what each scenario spec exercised the last time it passed. This is a heuristic; the merge run on main runs the whole group.',
    '',
    '| Changed file | Result |',
    '| --- | --- |'
  );
  for (const line of result.why) {
    const split = line.indexOf(': ');
    lines.push(`| \`${line.slice(0, split)}\` | ${line.slice(split + 2)} |`);
  }
  lines.push('', `<details><summary>The ${result.specs.length} spec(s) and why</summary>`, '');
  for (const spec of result.specs) lines.push(`- \`${path.posix.basename(spec)}\`: ${result.perSpec.get(spec)}`);
  lines.push('', '</details>', '', `Skipped: ${total - result.specs.length} scenario spec(s) that did not exercise any changed file.`);
  return lines.join('\n');
}

// ─────────────────────────────── file system ───────────────────────────────

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}

const tracesPath = (dir) => path.join(dir, 'traces.json');
const exercisedPath = (dir) => path.join(dir, 'exercised.json');

function loadTraces(dir) {
  const parsed = readJson(tracesPath(dir), null);
  if (!parsed || parsed.version !== FORMAT_VERSION || typeof parsed.specs !== 'object') return emptyTraces();
  return mergeTraces(parsed, []);
}

function loadExercised(dir) {
  const parsed = readJson(exercisedPath(dir), null);
  if (!parsed || parsed.version !== FORMAT_VERSION || typeof parsed.specs !== 'object') return emptyExercised();
  return mergeExercised(parsed, []);
}

/** The resolver context of this repository, from the tracked files. */
function repoContext(root, entries) {
  const workspace = new Map();
  for (const filePath of entries.keys()) {
    const match = filePath.match(/^(packages\/[^/]+)\/package\.json$/);
    if (!match) continue;
    const name = (readJson(path.join(root, filePath), {}) || {}).name;
    if (name) workspace.set(name, `${match[1]}/`);
  }
  return {
    has: (p) => entries.has(p),
    workspace,
    // tsconfig `paths` of apps/backend.
    aliases: [
      { prefix: '@/', target: `${BACKEND}src/admin/`, scope: BACKEND },
      { prefix: '@person-resources/', target: `${BACKEND}src/api/admin/persons/resources/`, scope: BACKEND },
    ],
  };
}

function fileReader(root) {
  return (file) => {
    try {
      return fs.readFileSync(path.join(root, file), 'utf8');
    } catch (error) {
      return null;
    }
  };
}

/** What git does not know about a path: absent, a folder, or its content. */
function diskProbe(root) {
  const cache = new Map();
  return (p) => {
    if (cache.has(p)) return cache.get(p);
    let value = 'absent';
    try {
      const full = path.join(root, p);
      const stat = fs.statSync(full);
      if (stat.isDirectory()) {
        const names = fs.readdirSync(full).filter((n) => n !== 'node_modules' && n !== '.git' && n !== '.DS_Store' && !n.startsWith('.spec-pass-cache'));
        value = `dir:${names.sort().join('|')}`;
      } else {
        value = `disk:${sha256(fs.readFileSync(full))}`;
      }
    } catch (error) {
      value = 'absent';
    }
    cache.set(p, value);
    return value;
  };
}

/** The import closure of each unit spec: Map spec → { files, trees, flags }. */
function unitClosures(specs, root, entries) {
  const ctx = repoContext(root, entries);
  const read = fileReader(root);
  const cache = new Map();
  return new Map(specs.map((spec) => [spec, closureOf(spec, ctx, read, cache)]));
}

/**
 * The traced plan of unit specs: spec → { own, code, runner, flags }, or null
 * for a spec with no hash. Pure: `ctx` and `read` stand for the repository.
 */
function planUnits(specs, ctx, read, entries, runner, cache = new Map()) {
  const runnerDigest = runnerHash(entries);
  const out = {};
  for (const spec of specs) {
    const own = entries.get(spec);
    if (!own) {
      out[spec] = null;
      continue;
    }
    const closure = closureOf(spec, ctx, read, cache);
    out[spec] = { own, code: codeKey(spec, closure, entries, runner), runner: runnerDigest, flags: closure.flags };
  }
  return out;
}

/** The same, for the repository at `root` (`entries` from readTreeEntries). */
function planUnitSpecs(specs, root, entries, runner) {
  return planUnits(specs, repoContext(root, entries), fileReader(root), entries, runner);
}

/** Call `onLine(text)` for every line of a file, without loading it whole. */
function eachLine(file, onLine) {
  let fd = null;
  try {
    fd = fs.openSync(file, 'r');
  } catch (error) {
    return false;
  }
  try {
    const buffer = Buffer.alloc(1 << 20);
    let rest = '';
    for (;;) {
      const size = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (!size) break;
      const parts = (rest + buffer.toString('utf8', 0, size)).split('\n');
      rest = parts.pop();
      for (const part of parts) if (part) onLine(part);
    }
    if (rest) onLine(rest);
  } finally {
    fs.closeSync(fd);
  }
  return true;
}

/**
 * Recorder lines grouped by repo-relative spec path. The file of a whole unit
 * suite is large (jest's module loads are in it), so it is read in pieces and
 * `skip(spec, line)` drops a line before it is kept.
 */
function readRecorderLines(file, root, skip = () => false) {
  const bySpec = new Map();
  const seen = new Map();
  const rel = (p) => path.relative(root, p).split(path.sep).join('/');
  eachLine(file, (raw) => {
    let line = null;
    try {
      line = JSON.parse(raw);
    } catch (error) {
      return;
    }
    if (!line || !line.s) return;
    const spec = rel(line.s);
    const kept = { k: line.k, p: line.k === 'p' || line.k === 's' ? '' : rel(line.p) };
    if (kept.k !== 's' && kept.k !== 'p' && ((kept.k === 'f' && IGNORED_READ(kept.p)) || skip(spec, kept))) return;
    if (!bySpec.has(spec)) {
      bySpec.set(spec, []);
      seen.set(spec, new Set());
    }
    const key = `${kept.k}\0${kept.p}`;
    if (seen.get(spec).has(key)) return;
    seen.get(spec).add(key);
    bySpec.get(spec).push(kept);
  });
  return bySpec;
}

/**
 * Keep the exercised-function recordings of the specs that passed cleanly.
 * `file`: the recorder's output (one JSON line per spec). Returns how many.
 */
function foldExercised({ file, passed, dir, root, meta = {}, now = Date.now() }) {
  const rel = (p) => path.relative(root, p).split(path.sep).join('/');
  const ok = new Set(passed);
  const exercised = loadExercised(dir);
  let added = 0;
  eachLine(file, (raw) => {
    let line = null;
    try {
      line = JSON.parse(raw);
    } catch (error) {
      return;
    }
    if (!line || !line.s || !line.files) return;
    const spec = rel(line.s);
    if (!ok.has(spec)) return;
    const files = {};
    for (const [abs, ids] of Object.entries(line.files)) {
      const p = rel(abs);
      if (!IGNORED_READ(p)) files[p] = ids;
    }
    exercised.specs[spec] = { date: new Date(now).toISOString(), sha: meta.sha || '', run: meta.run || '', files };
    added += 1;
  });
  if (added) writeJson(exercisedPath(dir), exercised);
  return added;
}

/** Changed files of a PR checkout: against the merge's first parent, or `base`. */
function changedFiles(root, base) {
  let from = base;
  try {
    const parents = git(['rev-list', '--parents', '-n', '1', 'HEAD'], root).trim().split(' ');
    if (parents.length === 3) from = parents[1];
  } catch (error) {
    from = base;
  }
  if (!from) throw new Error('no base commit to compare with');
  const out = git(['diff', '--name-status', '--no-renames', '-z', from, 'HEAD'], root).split('\0');
  const changed = [];
  for (let i = 0; i + 1 < out.length; i += 2) changed.push({ status: out[i].trim()[0], path: out[i + 1] });
  return changed;
}

function appendSummary(text, env = process.env) {
  if (!env.GITHUB_STEP_SUMMARY) return;
  try {
    fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n\n`);
  } catch (error) {
    // The summary is a courtesy; never fail a run over it.
  }
}

/**
 * The spec files of one jest run that failed: a failing test, or a file that
 * did not load. `summary` is what jest-batch-summary-reporter.js writes.
 */
function failedSuites(summary) {
  return ((summary && summary.suites) || [])
    .filter((s) => s && typeof s.path === 'string' && (Number(s.failed) > 0 || s.execError === true))
    .map((s) => s.path);
}

// ─────────────────────────────────── CLI ───────────────────────────────────

function main(argv) {
  const [command, ...rest] = argv;
  const options = {};
  for (let i = 0; i < rest.length; i += 1) {
    if (rest[i] === '--base') options.base = rest[(i += 1)];
    else if (rest[i] === '--dir') options.dir = rest[(i += 1)];
    else if (rest[i] === '--summary') options.summary = rest[(i += 1)];
  }
  if (command === 'failed') {
    const root = fs.realpathSync(git(['rev-parse', '--show-toplevel'], process.cwd()).trim());
    const failed = failedSuites(readJson(options.summary, null)).map((p) => path.relative(root, p).split(path.sep).join('/'));
    if (failed.length) console.log(failed.join('\n'));
    return 0;
  }
  if (command !== 'scenarios') {
    console.error('usage: focused-tests.js scenarios --base <sha> [--dir <cache dir>] | failed --summary <file>');
    return 2;
  }
  // Lazy: spec-pass-cache.js requires this file too.
  const cache = require('./spec-pass-cache');
  const root = fs.realpathSync(git(['rev-parse', '--show-toplevel'], process.cwd()).trim());
  const dir = options.dir || path.join(root, '.spec-pass-cache');
  const entries = cache.readTreeEntries(root);
  const scenarioSpecs = [...entries.keys()].filter((p) => SCENARIO_SPEC_RE.test(p));
  const changed = changedFiles(root, options.base);
  const ctx = repoContext(root, entries);
  const read = fileReader(root);
  const closures = new Map();
  const walkCache = new Map();
  const helperImporters = (helper) =>
    scenarioSpecs.filter((spec) => {
      if (!closures.has(spec)) closures.set(spec, closureOf(spec, ctx, read, walkCache).files);
      return closures.get(spec).has(helper);
    });
  // Who imports whom, across the backend source: built only when a changed
  // file turns out to be one no recorded spec exercised.
  let reverse = null;
  const importersOf = (file) => {
    if (!reverse) {
      reverse = new Map();
      for (const source of entries.keys()) {
        if (!source.startsWith(`${BACKEND}src/`) || !CODE_FILE_RE.test(source) || /\.spec\.[cm]?[jt]sx?$/.test(source)) continue;
        const text = read(source);
        if (text == null) continue;
        for (const specifier of scanImports(text).specifiers) {
          for (const dep of resolveSpecifier(specifier, source, ctx).files || []) {
            if (!reverse.has(dep)) reverse.set(dep, []);
            reverse.get(dep).push(source);
          }
        }
      }
    }
    return reverse.get(file) || [];
  };
  const off = cache.offReason(cache.readOffInputs(root)) || (String(process.env.FOCUSED_TESTS || '').toLowerCase() === 'off' ? 'FOCUSED_TESTS=off' : null);
  const result = selectScenarios({
    changed,
    scenarioSpecs,
    exercised: exercisedFiles(loadExercised(dir)),
    helperImporters,
    importersOf,
    off,
  });
  const summary = scenarioSummary(result, scenarioSpecs.length);
  console.error(summary);
  appendSummary(summary);
  const title = `Scenario group: ${result.specs.length} of ${scenarioSpecs.length} run`;
  const detail = result.whole ? `The whole group runs: ${result.whole}.` : result.why.slice(0, 6).join('; ');
  console.error(`::notice title=${title}::${detail}`);
  if (result.specs.length) console.log(result.specs.join('\n'));
  return 0;
}

module.exports = {
  BOOT_CHECK_SPEC,
  COMMON_MIN_SPECS,
  EXERCISED_MAX_AGE_DAYS,
  SCENARIO_SPEC_RE,
  SCENARIO_TRIGGER_SOURCE,
  addTrace,
  appendSummary,
  changedFiles,
  closureOf,
  codeKey,
  compactReads,
  decideUnit,
  diskProbe,
  emptyExercised,
  emptyTraces,
  exercisedFiles,
  exercisedPath,
  failedSuites,
  foldExercised,
  isRunnerInput,
  isScenarioTrigger,
  loadExercised,
  loadTraces,
  mergeExercised,
  mergeTraces,
  planUnitSpecs,
  planUnits,
  readRecorderLines,
  readsFromLines,
  readsHash,
  repoContext,
  resolveSpecifier,
  runnerHash,
  scanImports,
  scenarioSummary,
  selectScenarios,
  tracedFingerprint,
  tracesPath,
  unitClosures,
  unitSummary,
  writeJson,
};

if (require.main === module) {
  // exitCode, not exit(): a piped stdout must drain before the process ends.
  process.exitCode = main(process.argv.slice(2));
}
