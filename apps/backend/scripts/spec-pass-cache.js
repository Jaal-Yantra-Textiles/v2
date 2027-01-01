#!/usr/bin/env node

/**
 * Spec pass ledger: do not run a spec again when it already passed with the
 * SAME inputs.
 *
 * A spec's fingerprint is one hash of
 *   (a) the spec file itself,
 *   (b) everything it can depend on, and
 *   (c) the runner inputs (lockfile, jest configs, test setup and helpers, the
 *       workflow file with its test env, the node major version).
 * A pass is stored under that fingerprint. Next time, a spec whose fingerprint
 * is in the ledger is skipped; any change to (a), (b) or (c) gives a new
 * fingerprint, so the spec runs.
 *
 * (b) is COARSE ON PURPOSE. A wrong skip hides a red main; a needless run only
 * costs minutes.
 *   • "backend" scope, for integration specs (integration-tests/**): they boot
 *     the whole backend, so they depend on every tracked file under
 *     apps/backend and packages/, except OTHER spec files.
 *   • "repo" scope, for every other spec (unit specs): every tracked file in
 *     the repository except other spec files. No import walk: unit specs here
 *     read files by path (drift guards read sources, workflows, the portal),
 *     which a static import walk cannot see.
 *
 * What is NOT in the fingerprint, and so cannot trigger a run: the Postgres
 * image (the workflow uses `postgres:latest`), the runner image, the clock,
 * the network. Entries expire after 30 days and the nightly full suite never
 * reads the ledger; those two are the net for that.
 *
 * CommonJS on purpose (the task sheet said .mjs): jest cannot require an .mjs
 * file, and both the unit spec and run-batched-tests.js need these functions.
 *
 * CLI (paths relative to the current directory, or to the repo root):
 *   fingerprint <spec...>                      print "<hash>  <spec>"
 *   filter [--always <spec>]... <spec...>      stdout: the specs that must run
 *   plan <spec...>                             write the plan, skip nothing
 *   record [--summary <file>] <spec...>        add passes to the ledger
 *   merge <ledger...>                          fold other ledgers into --ledger
 * Options: --ledger <file> (default <repo>/.spec-pass-cache/ledger.json),
 *          --plan <file>   (fingerprints taken BEFORE the tests ran),
 *          --specs-file <file> (more specs, one per line).
 * Off switches: SPEC_PASS_CACHE=off, a PR label `all-tests`, or `[all-tests]`
 * in the head commit message. Off means "skip nothing"; passes are still kept.
 */

const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Focused selection (traced unit inputs, scenario recordings). It requires this
// file back only inside its own CLI, so the cycle is harmless.
const focused = require('./focused-tests');

const FORMAT_VERSION = 1;
const MAX_AGE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const OFF_TOKEN = '[all-tests]';
const OFF_LABEL = 'all-tests';

const SPEC_FILE_RE = /\.spec\.[cm]?[jt]sx?$/;

// The ledger's own files, and the release bot's changelog (rewritten by every
// release commit, read by no test).
const NEVER_AN_INPUT = (p) => p.startsWith('.spec-pass-cache') || p === 'CHANGELOG.md';

const BACKEND_SCOPE_DIRS = ['apps/backend/', 'packages/'];
const BACKEND_SCOPE_FILES = new Set([
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  '.npmrc',
  '.github/workflows/test-and-release.yml',
]);

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

const toPosix = (p) => p.split(path.sep).join('/');

// ───────────────────────────── pure functions ──────────────────────────────

/** Which dependency scope a spec gets. Unknown shapes get the widest one. */
function specScope(spec) {
  if (spec.startsWith('apps/backend/integration-tests/') && !/\.unit\.spec\./.test(spec)) {
    return 'backend';
  }
  return 'repo';
}

/** Is this tracked file an input of specs in `scope`? Other specs never are. */
function isInput(filePath, scope) {
  if (NEVER_AN_INPUT(filePath)) return false;
  if (SPEC_FILE_RE.test(filePath)) return false;
  if (scope === 'repo') return true;
  return BACKEND_SCOPE_FILES.has(filePath) || BACKEND_SCOPE_DIRS.some((d) => filePath.startsWith(d));
}

/**
 * The release bot bumps only `version` in the root package.json on every
 * release. Hash the file without it, or every release would re-run everything.
 */
function normalisePackageJson(text) {
  try {
    const parsed = JSON.parse(text);
    delete parsed.version;
    return JSON.stringify(parsed);
  } catch (error) {
    return text;
  }
}

/** One hash over every input file of a scope. `entries`: Map path → hash. */
function scopeHash(entries, scope) {
  const lines = [];
  for (const [filePath, hash] of entries) {
    if (isInput(filePath, scope)) lines.push(`${filePath}\0${hash}`);
  }
  lines.sort();
  return sha256(lines.join('\n'));
}

/**
 * Fingerprint of one spec, or null when the spec is not among the files (a
 * spec we cannot hash is never skipped and never recorded).
 */
function fingerprintSpec(spec, entries, runner, scopeHashes = {}) {
  const own = entries.get(spec);
  if (!own) return null;
  const scope = specScope(spec);
  if (!scopeHashes[scope]) scopeHashes[scope] = scopeHash(entries, scope);
  return sha256(
    JSON.stringify({
      v: FORMAT_VERSION,
      spec,
      own,
      scope,
      inputs: scopeHashes[scope],
      node: String(runner.nodeMajor),
      salt: runner.salt || '',
    })
  );
}

function emptyLedger() {
  return { version: FORMAT_VERSION, entries: {} };
}

function isFresh(entry, now) {
  const at = Date.parse(entry && entry.date);
  return Number.isFinite(at) && now - at <= MAX_AGE_DAYS * DAY_MS;
}

/** Drop entries older than 30 days (or with no readable date). */
function pruneLedger(ledger, now = Date.now()) {
  const entries = {};
  for (const [fp, entry] of Object.entries((ledger && ledger.entries) || {})) {
    if (isFresh(entry, now)) entries[fp] = entry;
  }
  return { version: FORMAT_VERSION, entries };
}

/** Why the ledger must not be used on this run, or null. */
function offReason({ env = {}, labels = [], commitMessage = '' } = {}) {
  const flag = String(env.SPEC_PASS_CACHE || '').toLowerCase();
  if (['off', '0', 'false', 'no'].includes(flag)) return 'SPEC_PASS_CACHE=off';
  if (labels.includes(OFF_LABEL)) return `the PR has the "${OFF_LABEL}" label`;
  if (commitMessage.includes(OFF_TOKEN)) return `the commit message has ${OFF_TOKEN}`;
  return null;
}

/**
 * Split specs into run and skip.
 * `fingerprints`: Map spec → fingerprint|null. `always`: specs never skipped.
 */
function filterSpecs({ specs, fingerprints, ledger, always = [], off = null, now = Date.now() }) {
  const run = [];
  const skipped = [];
  const pinned = new Set(always);
  for (const spec of specs) {
    const fp = fingerprints.get(spec);
    const entry = fp && ledger.entries[fp];
    const hit = !off && !pinned.has(spec) && entry && entry.spec === spec && isFresh(entry, now);
    if (hit) skipped.push({ spec, entry });
    else run.push(spec);
  }
  return { run, skipped };
}

/** Add passes. A spec without a fingerprint is left out. Returns how many. */
function recordPasses({ ledger, specs, fingerprints, meta, now = Date.now() }) {
  let added = 0;
  for (const spec of specs) {
    const fp = fingerprints.get(spec);
    if (!fp) continue;
    ledger.entries[fp] = {
      spec,
      sha: meta.sha || '',
      run: meta.run || '',
      attempt: meta.attempt || '',
      event: meta.event || '',
      date: new Date(now).toISOString(),
    };
    added += 1;
  }
  return added;
}

/** Fold `others` into `base`; for the same fingerprint the newest pass wins. */
function mergeLedgers(base, others, now = Date.now()) {
  const merged = pruneLedger(base, now);
  for (const other of others) {
    for (const [fp, entry] of Object.entries(pruneLedger(other, now).entries)) {
      const have = merged.entries[fp];
      if (!have || Date.parse(entry.date) > Date.parse(have.date)) merged.entries[fp] = entry;
    }
  }
  return merged;
}

/**
 * The suites of one jest run that count as a pass worth remembering: at least
 * one test passed, none failed, none needed a retry, and the file loaded.
 * A file with only skipped or todo tests proved nothing, so it is left out.
 * `summary` is what scripts/jest-batch-summary-reporter.js writes.
 */
function cleanPasses(summary) {
  const suites = (summary && summary.suites) || [];
  return suites
    .filter(
      (s) =>
        s &&
        typeof s.path === 'string' &&
        s.execError === false &&
        s.failed === 0 &&
        s.retried === 0 &&
        Number(s.passed) >= 1
    )
    .map((s) => s.path);
}

// ─────────────────────────────── file system ───────────────────────────────

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

function repoRoot(cwd = process.cwd()) {
  return fs.realpathSync(git(['rev-parse', '--show-toplevel'], cwd).trim());
}

// A value no ledger entry can hold: the spec runs and its pass is never reused.
const unhashable = () => `unhashable:${crypto.randomBytes(12).toString('hex')}`;

/**
 * Every tracked file with its content hash, as the WORKING TREE has it: the
 * index gives the hash of an unchanged file, and anything `git status` reports
 * (changed, new, deleted) is hashed from disk. CI rewrites the tracked
 * apps/backend/.env.test before the tests, so the test env is part of this.
 */
function readTreeEntries(root) {
  const entries = new Map();
  for (const record of git(['ls-files', '-s', '-z'], root).split('\0')) {
    if (!record) continue;
    const tab = record.indexOf('\t');
    const [mode, hash] = record.slice(0, tab).split(' ');
    entries.set(record.slice(tab + 1), mode === '160000' ? `gitlink:${hash}` : hash);
  }
  const status = git(['status', '--porcelain', '-z', '--untracked-files=all', '--no-renames'], root);
  for (const record of status.split('\0')) {
    if (record.length < 4) continue;
    const filePath = record.slice(3);
    const full = path.join(root, filePath);
    let stat = null;
    try {
      stat = fs.statSync(full);
    } catch (error) {
      stat = null;
    }
    if (!stat) {
      entries.delete(filePath);
    } else if (stat.isDirectory()) {
      // A submodule at another commit, or with local changes.
      let value = unhashable();
      try {
        if (!git(['status', '--porcelain'], full).trim()) {
          value = `gitlink:${git(['rev-parse', 'HEAD'], full).trim()}`;
        }
      } catch (error) {
        value = unhashable();
      }
      entries.set(filePath.replace(/\/$/, ''), value);
    } else {
      entries.set(filePath, `wt:${sha256(fs.readFileSync(full))}`);
    }
  }
  const rootPackage = path.join(root, 'package.json');
  if (entries.has('package.json') && fs.existsSync(rootPackage)) {
    entries.set('package.json', `pkg:${sha256(normalisePackageJson(fs.readFileSync(rootPackage, 'utf8')))}`);
  }
  return entries;
}

function runnerInputs(env = process.env) {
  return { nodeMajor: process.versions.node.split('.')[0], salt: env.SPEC_PASS_SALT || '' };
}

/** Repo-root-relative posix path of a spec given relative to `cwd` or the root. */
function toRepoPath(spec, root, cwd = process.cwd()) {
  const fromCwd = path.resolve(cwd, spec);
  let full = fs.existsSync(fromCwd) ? fromCwd : path.resolve(root, spec);
  try {
    full = fs.realpathSync(full);
  } catch (error) {
    // Missing file: keep the unresolved path, it will get no fingerprint.
  }
  return toPosix(path.relative(root, full));
}

function fingerprintAll(repoSpecs, root, env = process.env, entries = readTreeEntries(root)) {
  const runner = runnerInputs(env);
  const scopeHashes = {};
  const out = new Map();
  for (const spec of repoSpecs) out.set(spec, fingerprintSpec(spec, entries, runner, scopeHashes));
  return out;
}

function defaultLedgerPath(root) {
  return path.join(root, '.spec-pass-cache', 'ledger.json');
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return fallback;
  }
}

function loadLedger(file) {
  const parsed = readJson(file, null);
  if (!parsed || parsed.version !== FORMAT_VERSION || typeof parsed.entries !== 'object') return emptyLedger();
  return pruneLedger(parsed);
}

function saveLedger(file, ledger) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(pruneLedger(ledger)));
  fs.renameSync(tmp, file);
  // Outside the cached folder, so a restored ledger never looks changed.
  fs.writeFileSync(`${path.dirname(file)}.dirty`, new Date().toISOString());
}

function loadPlan(file) {
  const parsed = file ? readJson(file, null) : null;
  return new Map(Object.entries((parsed && parsed.specs) || {}));
}

/** The traced half of the plan: unit spec → { own, code, runner, flags }. */
function loadTracedPlan(file) {
  const parsed = file ? readJson(file, null) : null;
  return (parsed && parsed.traced) || {};
}

function savePlan(file, fingerprints, traced = {}) {
  if (!file) return;
  const merged = loadPlan(file);
  for (const [spec, fp] of fingerprints) merged.set(spec, fp);
  const mergedTraced = { ...loadTracedPlan(file), ...traced };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ specs: Object.fromEntries(merged), traced: mergedTraced }));
}

/**
 * How unit specs are skipped on this run.
 *   'traced': by their real inputs (imports + files read), see focused-tests.js.
 *             Pull requests use this.
 *   'repo':   the coarse rule (any non-spec file in the repository). The main
 *             push uses this, so it is a net for the traced rule itself.
 * FOCUSED_TESTS=off forces the coarse rule everywhere.
 */
function unitMode(env = process.env) {
  if (String(env.FOCUSED_TESTS || '').toLowerCase() === 'off') return 'repo';
  return String(env.SPEC_PASS_UNIT_MODE || '').toLowerCase() === 'traced' ? 'traced' : 'repo';
}

function runMeta(env = process.env) {
  return {
    sha: env.SPEC_PASS_HEAD_SHA || env.GITHUB_SHA || '',
    run: env.GITHUB_RUN_ID || 'local',
    attempt: env.GITHUB_RUN_ATTEMPT || '',
    event: env.GITHUB_EVENT_NAME || 'local',
  };
}

function readOffInputs(root, env = process.env) {
  let labels = [];
  try {
    const parsed = JSON.parse(env.SPEC_PASS_LABELS || '[]');
    if (Array.isArray(parsed)) labels = parsed.map(String);
  } catch (error) {
    labels = [];
  }
  let commitMessage = env.SPEC_PASS_COMMIT_MESSAGE || '';
  if (!commitMessage && env.SPEC_PASS_HEAD_SHA) {
    try {
      commitMessage = git(['log', '-1', '--format=%B', env.SPEC_PASS_HEAD_SHA], root);
    } catch (error) {
      commitMessage = '';
    }
  }
  return { env, labels, commitMessage };
}

/** Fingerprint the specs now (before the tests) and keep them in the plan. */
function planSpecs({ specs, planFile, root = repoRoot(), cwd = process.cwd(), env = process.env }) {
  const repoSpecs = specs.map((s) => toRepoPath(s, root, cwd));
  const entries = readTreeEntries(root);
  const fingerprints = fingerprintAll(repoSpecs, root, env, entries);
  // The traced plan of the unit specs. A problem here only means "no traced
  // skip and no trace recorded": the coarse fingerprints above still stand.
  let traced = {};
  try {
    const units = repoSpecs.filter((spec) => specScope(spec) === 'repo');
    if (units.length) traced = focused.planUnitSpecs(units, root, entries, runnerInputs(env));
  } catch (error) {
    console.error(`spec pass ledger: no traced plan (${error.message})`);
    traced = {};
  }
  savePlan(planFile, fingerprints, traced);
  return { repoSpecs, fingerprints, traced, entries };
}

/**
 * Traced decisions for the unit specs among `repoSpecs`: Map spec →
 * { run, kind, why, entry }. Specs in `always` and integration specs are left
 * out (the coarse rule decides those).
 */
function decideTraced({ repoSpecs, traced, entries, ledger, dir, root, always = [], now = Date.now() }) {
  const traces = focused.loadTraces(dir);
  const disk = focused.diskProbe(root);
  const pinned = new Set(always);
  const decisions = new Map();
  for (const spec of repoSpecs) {
    if (specScope(spec) !== 'repo' || pinned.has(spec)) continue;
    let hit = null;
    const decision = focused.decideUnit({
      spec,
      plan: traced[spec],
      traces: traces.specs[spec] || [],
      hasPass: (fp) => {
        const entry = ledger.entries[fp];
        if (entry && entry.spec === spec && isFresh(entry, now)) {
          hit = entry;
          return true;
        }
        return false;
      },
      readsDigest: (reads) => focused.readsHash(reads, entries, disk),
    });
    decisions.set(spec, { ...decision, entry: hit });
  }
  return decisions;
}

/**
 * After a jest run: keep a trace (what the spec imports and what it read) for
 * every unit spec that passed cleanly, and a traced pass for those that can be
 * traced. Needs the recorder's output (SPEC_READS_FILE); without a start
 * marker for a spec nothing is kept for it, so it simply runs next time.
 */
function recordTraced({ specs, tracedPlan, ledger, dir, root, env = process.env, now = Date.now() }) {
  if (!env.SPEC_READS_FILE) return 0;
  const units = specs.filter((spec) => specScope(spec) === 'repo' && tracedPlan[spec] && tracedPlan[spec].code);
  if (!units.length) return 0;
  const entries = readTreeEntries(root);
  const disk = focused.diskProbe(root);
  const traces = focused.loadTraces(dir);
  const closures = focused.unitClosures(units, root, entries);
  // jest's own module loads are recorded too. What the import walk already
  // holds is in the code key; keeping it out here keeps the trace small and
  // stops a well-imported folder from collapsing into "the whole folder".
  const wanted = new Set(units);
  const lines = focused.readRecorderLines(
    env.SPEC_READS_FILE,
    root,
    (spec, line) => !wanted.has(spec) || (line.k === 'f' && closures.get(spec).files.has(line.p))
  );
  let added = 0;
  for (const spec of units) {
    const own = lines.get(spec);
    if (!own || !own.some((line) => line.k === 's')) continue;
    const plan = tracedPlan[spec];
    const reads = focused.readsFromLines(own);
    const opaque = (plan.flags && plan.flags[0]) || (reads.spawned ? 'it starts a process' : '');
    focused.addTrace(traces, spec, {
      code: plan.code,
      own: plan.own,
      runner: plan.runner,
      reads: { files: reads.files, dirs: reads.dirs, trees: reads.trees },
      opaque,
      date: new Date(now).toISOString(),
    });
    if (opaque) continue;
    const fp = focused.tracedFingerprint(spec, plan.code, focused.readsHash(reads, entries, disk));
    recordPasses({ ledger, specs: [spec], fingerprints: new Map([[spec, fp]]), meta: runMeta(env), now });
    added += 1;
  }
  focused.writeJson(focused.tracesPath(dir), traces);
  return added;
}

/**
 * Record passes into the ledger file. With `summaryFile`, only the clean passes
 * of that jest run; without it, every spec in `specs`. Fingerprints come from
 * the plan when there is one (taken before the tests could touch the tree).
 */
function recordToFile({ ledgerFile, planFile, summaryFile, specs = [], root = repoRoot(), cwd = process.cwd(), env = process.env }) {
  let repoSpecs = specs.map((s) => toRepoPath(s, root, cwd));
  if (summaryFile) {
    const summary = readJson(summaryFile, null);
    if (!summary) return { added: 0, specs: [] };
    const passed = cleanPasses(summary).map((p) => toRepoPath(p, root, cwd));
    repoSpecs = repoSpecs.length ? passed.filter((p) => repoSpecs.includes(p)) : passed;
  }
  let fingerprints = loadPlan(planFile);
  if (!planFile) fingerprints = fingerprintAll(repoSpecs, root, env);
  const known = repoSpecs.filter((s) => fingerprints.get(s));
  if (!known.length) return { added: 0, specs: [] };
  const file = ledgerFile || defaultLedgerPath(root);
  const ledger = loadLedger(file);
  const added = recordPasses({ ledger, specs: known, fingerprints, meta: runMeta(env) });
  // Focused selection: traces of the unit specs, and what the scenario specs
  // exercised. Neither may cost a coarse pass that was just recorded.
  let traced = 0;
  try {
    traced = recordTraced({ specs: known, tracedPlan: loadTracedPlan(planFile), ledger, dir: path.dirname(file), root, env });
  } catch (error) {
    console.error(`spec pass ledger: traces not kept (${error.message})`);
  }
  saveLedger(file, ledger);
  try {
    if (env.SPEC_EXERCISED_FILE) {
      focused.foldExercised({ file: env.SPEC_EXERCISED_FILE, passed: known, dir: path.dirname(file), root, meta: runMeta(env) });
      // Folded (or failed and so not wanted): start the next jest run clean.
      if (fs.existsSync(env.SPEC_EXERCISED_FILE)) fs.writeFileSync(env.SPEC_EXERCISED_FILE, '');
    }
  } catch (error) {
    console.error(`spec pass ledger: scenario recordings not kept (${error.message})`);
  }
  if (env.SPEC_READS_FILE && known.some((spec) => specScope(spec) === 'repo')) {
    let size = 'missing';
    try {
      size = `${Math.round(fs.statSync(env.SPEC_READS_FILE).size / 1024)} KB`;
    } catch (error) {
      size = 'missing';
    }
    console.error(`spec pass ledger: kept ${traced} traced unit pass(es) (reads file: ${size})`);
  }
  return { added, specs: known };
}

// ─────────────────────────────────── CLI ───────────────────────────────────

function parseArgs(argv) {
  const options = { always: [], specs: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--ledger') options.ledger = argv[(i += 1)];
    else if (arg === '--plan') options.plan = argv[(i += 1)];
    else if (arg === '--summary') options.summary = argv[(i += 1)];
    else if (arg === '--always') options.always.push(argv[(i += 1)]);
    else if (arg === '--report') options.report = true;
    else if (arg === '--specs-file') {
      // One spec per line: the whole unit suite is too long for a shell variable.
      const lines = fs.readFileSync(argv[(i += 1)], 'utf8').split('\n');
      options.specs.push(...lines.map((l) => l.trim()).filter(Boolean));
    }
    else options.specs.push(arg);
  }
  return options;
}

function main(argv) {
  const [command, ...rest] = argv;
  const options = parseArgs(rest);
  const root = repoRoot();
  const ledgerFile = options.ledger || defaultLedgerPath(root);

  if (command === 'fingerprint') {
    const { repoSpecs, fingerprints } = planSpecs({ specs: options.specs, planFile: options.plan, root });
    repoSpecs.forEach((spec) => console.log(`${fingerprints.get(spec) || 'no-fingerprint'}  ${spec}`));
    return 0;
  }

  if (command === 'plan') {
    planSpecs({ specs: options.specs, planFile: options.plan, root });
    return 0;
  }

  if (command === 'filter') {
    if (!options.specs.length) return 0;
    const { repoSpecs, fingerprints, traced, entries } = planSpecs({ specs: options.specs, planFile: options.plan, root });
    const given = new Map(repoSpecs.map((spec, i) => [spec, options.specs[i]]));
    const off = offReason(readOffInputs(root));
    const ledger = loadLedger(ledgerFile);
    const always = options.always.map((s) => toRepoPath(s, root));
    // The coarse rule first: a spec that passed with nothing at all changed.
    let { run, skipped } = filterSpecs({ specs: repoSpecs, fingerprints, ledger, always, off });
    // Then, on a pull request, the traced rule for the unit specs still to run.
    const mode = unitMode();
    let decisions = new Map();
    if (!off && mode === 'traced') {
      try {
        decisions = decideTraced({ repoSpecs: run, traced, entries, ledger, dir: path.dirname(ledgerFile), root, always });
      } catch (error) {
        console.error(`::warning title=Spec pass ledger::traced selection failed (${error.message}): running every unit spec.`);
        decisions = new Map();
      }
      const alsoSkipped = run.filter((spec) => decisions.has(spec) && !decisions.get(spec).run);
      skipped = skipped.concat(alsoSkipped.map((spec) => ({ spec, entry: decisions.get(spec).entry || {} })));
      run = run.filter((spec) => !alsoSkipped.includes(spec));
    }
    // The summary first, then the long lists.
    if (options.report) {
      const runSet = new Set(run);
      const summary = focused.unitSummary(
        repoSpecs.map((spec) => ({ spec, run: runSet.has(spec), kind: off ? 'off' : (decisions.get(spec) || {}).kind || 'unknown' })),
        { off, mode }
      );
      console.error(summary);
      focused.appendSummary(summary);
    }
    if (skipped.length > 20) console.error(`::group::${skipped.length} spec file(s) skipped, each passed before`);
    for (const { spec, entry } of skipped) {
      console.error(`${spec}: skipped, passed before on ${String(entry.sha).slice(0, 9)} run ${entry.run}`);
    }
    if (skipped.length > 20) console.error('::endgroup::');
    if (decisions.size) {
      const running = run.filter((spec) => decisions.has(spec));
      if (running.length > 20) console.error(`::group::${running.length} unit spec file(s) run, and why`);
      for (const spec of running) console.error(`${spec}: runs, ${decisions.get(spec).why}`);
      if (running.length > 20) console.error('::endgroup::');
    }
    if (off) {
      console.error(`::notice title=Spec pass ledger::Off for this run (${off}): running all ${repoSpecs.length} spec file(s).`);
    } else if (skipped.length) {
      const names = skipped.map((s) => `${path.posix.basename(s.spec)} (run ${s.entry.run})`);
      const shown = names.slice(0, 15).join(', ') + (names.length > 15 ? `, and ${names.length - 15} more (all listed in the log)` : '');
      console.error(
        `::notice title=Spec pass ledger::Skipped ${skipped.length} of ${repoSpecs.length} spec file(s): each already passed ` +
          `with the same spec, code and test setup. ${shown}. To run everything: add the "${OFF_LABEL}" label, ` +
          `or put ${OFF_TOKEN} in the commit message.`
      );
    }
    if (run.length) console.log(run.map((spec) => given.get(spec)).join('\n'));
    return 0;
  }

  if (command === 'record') {
    if (!options.summary && !options.specs.length) return 0;
    const { added, specs } = recordToFile({
      ledgerFile,
      planFile: options.plan,
      summaryFile: options.summary,
      specs: options.specs,
      root,
    });
    const list = specs.length > 20 ? '' : `: ${specs.join(' ')}`;
    console.error(`spec pass ledger: recorded ${added} pass(es)${added ? list : ''}`);
    return 0;
  }

  if (command === 'merge') {
    const merged = mergeLedgers(loadLedger(ledgerFile), options.specs.map((file) => loadLedger(file)));
    saveLedger(ledgerFile, merged);
    // Each shard's traces and scenario recordings lie beside its ledger.
    try {
      const dir = path.dirname(ledgerFile);
      const dirs = options.specs.map((file) => path.dirname(file));
      focused.writeJson(focused.tracesPath(dir), focused.mergeTraces(focused.loadTraces(dir), dirs.map((d) => focused.loadTraces(d))));
      focused.writeJson(focused.exercisedPath(dir), focused.mergeExercised(focused.loadExercised(dir), dirs.map((d) => focused.loadExercised(d))));
    } catch (error) {
      console.error(`spec pass ledger: traces and recordings not merged (${error.message})`);
    }
    console.error(`spec pass ledger: ${Object.keys(merged.entries).length} pass(es) after merging ${options.specs.length} file(s)`);
    return 0;
  }

  console.error('usage: spec-pass-cache.js <fingerprint|filter|plan|record|merge> [--ledger f] [--plan f] [--summary f] [--always spec] <spec...>');
  return 2;
}

module.exports = {
  MAX_AGE_DAYS,
  OFF_LABEL,
  OFF_TOKEN,
  cleanPasses,
  decideTraced,
  emptyLedger,
  filterSpecs,
  fingerprintAll,
  fingerprintSpec,
  isInput,
  loadLedger,
  mergeLedgers,
  normalisePackageJson,
  offReason,
  planSpecs,
  pruneLedger,
  readTreeEntries,
  recordPasses,
  recordToFile,
  readOffInputs,
  recordTraced,
  runnerInputs,
  scopeHash,
  specScope,
  unitMode,
};

if (require.main === module) {
  // exitCode, not exit(): on a pipe the long lists above are written in the
  // background, and exit() cut them off (522 of 1,216 lines reached the log).
  process.exitCode = main(process.argv.slice(2));
}
