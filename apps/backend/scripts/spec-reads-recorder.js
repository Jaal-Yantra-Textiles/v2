/**
 * Records which paths a unit spec READS while it runs, so the spec pass ledger
 * can tell a drift guard's real inputs (see focused-tests.js, part A).
 *
 * Loaded by jest (setupFilesAfterEnv) only when SPEC_READS_FILE names a file.
 * It wraps the read functions of node's `fs` (the one shared object every
 * sandboxed spec gets) and appends one JSON line per new path:
 *   { s: <spec file>, k: 'f' | 'd' | 'p', p: <absolute path> }
 * 's' the spec started, 'f' a file read, opened, stat-ed or looked for (found
 * or not), 'd' a folder listing, 'p' a process was started (such a spec is
 * never skipped).
 *
 * It only observes: every call goes through to the real function unchanged,
 * and any failure inside the recorder is swallowed.
 */

const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');

const STATE = Symbol.for('jyt.spec-reads-recorder');
const NODE_MODULES = `${path.sep}node_modules${path.sep}`;

function install(outputFile) {
  const append = fs.appendFileSync.bind(fs);
  const state = { current: null, seen: new Set(), outputFile, pending: [] };
  // Written in small batches: a spec that walks the whole tree reads thousands
  // of paths. Flushed when the next spec starts, when a spec ends, and on exit.
  state.flush = () => {
    if (!state.pending.length) return;
    const text = `${state.pending.join('\n')}\n`;
    state.pending = [];
    try {
      append(state.outputFile, text);
    } catch (error) {
      // Lost lines only mean a spec runs again next time.
    }
  };
  process.on('exit', state.flush);
  const realpath = (fs.realpathSync.native || fs.realpathSync).bind(fs);

  const note = (kind, target) => {
    try {
      if (!state.current) return;
      let p = target;
      if (p && typeof p === 'object' && typeof p.href === 'string') p = require('url').fileURLToPath(p);
      if (Buffer.isBuffer(p)) p = p.toString();
      if (kind !== 'p') {
        if (typeof p !== 'string' || !p) return;
        p = path.resolve(p);
        try {
          p = realpath(p);
        } catch (error) {
          // Not there: the absence itself is what the spec saw.
        }
        // Installed packages are the lockfile's business, and jest's own module
        // loads would make this file enormous. (A workspace package resolves
        // to its real folder under packages/, so it is kept.)
        if (p.includes(NODE_MODULES)) return;
      } else {
        p = '';
      }
      const key = `${kind}\0${p}`;
      if (state.seen.has(key)) return;
      state.seen.add(key);
      state.pending.push(JSON.stringify({ s: state.current, k: kind, p }));
      if (state.pending.length >= 200) state.flush();
    } catch (error) {
      // Recording must never change what a test sees.
    }
  };

  const wrap = (holder, name, kind) => {
    const original = holder[name];
    if (typeof original !== 'function') return;
    const wrapped = function wrappedRead(target, ...rest) {
      note(kind, target);
      return original.call(this, target, ...rest);
    };
    // Keep util.promisify.custom and anything else hung on the function.
    for (const key of Reflect.ownKeys(original)) {
      if (key === 'length' || key === 'name' || key === 'prototype') continue;
      try {
        Object.defineProperty(wrapped, key, Object.getOwnPropertyDescriptor(original, key));
      } catch (error) {
        // A non-configurable own key: leave it.
      }
    }
    try {
      holder[name] = wrapped;
    } catch (error) {
      // Read-only on this node version: that call is simply not recorded.
    }
  };

  const FILE_CALLS = ['readFileSync', 'readFile', 'existsSync', 'exists', 'statSync', 'stat', 'lstatSync', 'lstat', 'accessSync', 'access', 'openSync', 'open', 'createReadStream', 'readlinkSync', 'readlink'];
  const DIR_CALLS = ['readdirSync', 'readdir', 'opendirSync', 'opendir'];
  FILE_CALLS.forEach((name) => wrap(fs, name, 'f'));
  DIR_CALLS.forEach((name) => wrap(fs, name, 'd'));
  if (fs.promises) {
    ['readFile', 'stat', 'lstat', 'access', 'open', 'readlink'].forEach((name) => wrap(fs.promises, name, 'f'));
    ['readdir', 'opendir'].forEach((name) => wrap(fs.promises, name, 'd'));
  }
  ['exec', 'execSync', 'execFile', 'execFileSync', 'spawn', 'spawnSync', 'fork'].forEach((name) => wrap(childProcess, name, 'p'));
  return state;
}

const outputFile = process.env.SPEC_READS_FILE;
if (outputFile) {
  if (!fs[STATE]) {
    Object.defineProperty(fs, STATE, { value: install(outputFile), enumerable: false });
  }
  const state = fs[STATE];
  let testPath = null;
  try {
    testPath = expect.getState().testPath || null;
  } catch (error) {
    testPath = null;
  }
  // A new spec file: its reads are its own.
  state.flush();
  state.current = testPath;
  state.seen = new Set();
  // A start marker: "this spec ran under the recorder", even if it reads nothing.
  if (testPath) {
    try {
      fs.appendFileSync(outputFile, `${JSON.stringify({ s: testPath, k: 's', p: '' })}\n`);
    } catch (error) {
      // No marker, no trace: the spec simply runs again next time.
    }
  }
  if (typeof afterAll === 'function') afterAll(() => state.flush());
}
