/**
 * A red run on main must be loud and actionable (test-and-release.yml, job
 * `notify`). Pull requests run a focused selection; the run after the merge is
 * the net, and it does not block the deploy or any other PR. So when it goes
 * red somebody has to be told, in the two places they will look:
 *
 *   1. ONE sticky tracking issue (label `main-red`), which lists each failing
 *      spec once, however many runs fail on it, and gets one comment per red
 *      run naming the commits since the last green run on main.
 *   2. One comment on each merged pull request the red run covers. A PR is
 *      told once per sticky issue, not once per red run.
 *
 * Attribution: the newest run on main cancels an older one, so a red run
 * speaks for EVERY commit since the last green run on main (merge run or
 * nightly), not only its own. The report names them all and says so.
 *
 * No email, Slack or WhatsApp: GitHub only.
 *
 * CommonJS, called from actions/github-script; the text builders are pure and
 * covered by main-red-report.unit.spec.ts.
 */

const MARKER = '<!-- backend-suite-red-sticky -->';
const TITLE = '🔴 The backend integration suite is red on main';
const LABEL = 'main-red';
const BLOCK_START = '<!-- failing-specs:start -->';
const BLOCK_END = '<!-- failing-specs:end -->';
const PR_MARKER = (issueNumber) => `<!-- main-red-notice:${issueNumber} -->`;

const short = (sha) => String(sha || '').slice(0, 9);

/** "a b  c" → ['a', 'b', 'c'], sorted, no repeats. */
function parseFailed(text) {
  return [...new Set(String(text || '').split(/\s+/).filter(Boolean))].sort();
}

/** The failing specs already listed in the issue body: Map spec → its line. */
function readFailingBlock(body) {
  const known = new Map();
  const text = String(body || '');
  const start = text.indexOf(BLOCK_START);
  const end = text.indexOf(BLOCK_END);
  if (start < 0 || end < start) return known;
  for (const line of text.slice(start + BLOCK_START.length, end).split('\n')) {
    const match = line.match(/^- `([^`]+)`/);
    if (match) known.set(match[1], line);
  }
  return known;
}

/**
 * The issue body with the failing-spec list brought up to date. A spec already
 * listed keeps its first line (where it first went red); a new one is added.
 * Returns { body, fresh } where `fresh` are the specs not listed before.
 */
function mergeFailingBlock(body, failed, { sha, runUrl }) {
  const known = readFailingBlock(body);
  const fresh = failed.filter((spec) => !known.has(spec));
  for (const spec of fresh) known.set(spec, `- \`${spec}\` first red at \`${short(sha)}\` ([run](${runUrl}))`);
  const lines = [...known.keys()].sort().map((spec) => known.get(spec));
  const block = [BLOCK_START, '### Failing specs', '', ...(lines.length ? lines : ['- none named yet']), BLOCK_END].join('\n');
  const text = String(body || '');
  const start = text.indexOf(BLOCK_START);
  const end = text.indexOf(BLOCK_END);
  const next = start >= 0 && end > start ? `${text.slice(0, start)}${block}${text.slice(end + BLOCK_END.length)}` : `${text.trimEnd()}\n\n${block}\n`;
  return { body: next, fresh };
}

function rangeText({ owner, repo, prev, sha, commits }) {
  if (!prev) return `\`${short(sha)}\` (no green run on main recorded to compare with)`;
  const count = commits.length ? `${commits.length} commit(s)` : 'commits';
  return `${count} since the last green run on main: [\`${short(prev)}...${short(sha)}\`](https://github.com/${owner}/${repo}/compare/${prev}...${sha})`;
}

function failedText(failed, fresh = failed) {
  if (!failed.length) return 'No spec was named: a batch died before it could report (open the run and read the last batch).';
  const isNew = new Set(fresh);
  return failed.map((spec) => `- \`${spec}\`${isNew.has(spec) ? ' (new)' : ''}`).join('\n');
}

/** The comment one red run adds to the sticky issue. */
function issueComment({ kind, owner, repo, sha, prev, commits, prs, failed, fresh, runUrl }) {
  const what = kind === 'schedule' ? 'NIGHTLY full suite' : 'merge run (whole unit suite, scenario group, smoke set)';
  const lines = [
    `🔴 ${what} failed at \`${short(sha)}\` ([run](${runUrl})).`,
    '',
    `Covers ${rangeText({ owner, repo, prev, sha, commits })}.`,
  ];
  if (prs.length) lines.push(`Pull requests in that range: ${prs.map((n) => `#${n}`).join(', ')}.`);
  lines.push('', failedText(failed, fresh));
  if (failed.length && !fresh.length) lines.push('', 'Nothing new: every failing spec is already listed above.');
  return lines.join('\n');
}

/** The comment a merged pull request gets, once per sticky issue. */
function prComment({ issueNumber, owner, repo, sha, prev, commits, prs, failed, runUrl }) {
  const others = prs.length > 1 ? ` That range holds ${prs.length} pull requests (${prs.map((n) => `#${n}`).join(', ')}), so this one may not be the cause.` : '';
  return [
    PR_MARKER(issueNumber),
    `🔴 The test run on \`main\` after this merge is red ([run](${runUrl})).`,
    '',
    `It covers ${rangeText({ owner, repo, prev, sha, commits })}.${others}`,
    '',
    failedText(failed),
    '',
    `Tracked in #${issueNumber}. Reproduce one spec: \`pnpm test:integration:http:shared ./integration-tests/http/<spec>\` (or \`pnpm test:unit --runTestsByPath <spec>\`).`,
    'The deploy was not held back by this run. Nothing is merged or reverted for you.',
  ].join('\n');
}

function newIssueBody(firstLine) {
  return [
    MARKER,
    '## The backend test suite is red on `main`',
    '',
    firstLine,
    '',
    'This issue is **sticky**: while main stays red, each failing run adds one',
    'comment here instead of filing a new issue, and each failing spec is listed',
    'once below. Only a GREEN nightly full run closes it.',
    '',
    '### Why this exists',
    '',
    'A pull request runs only the tests its change can affect. The run after the',
    'merge (whole unit suite, scenario group, smoke set) and the nightly full',
    'suite are the net. Neither blocks the deploy, so a red one has to announce',
    'itself here and on the pull requests it covers.',
    '',
    '### What to do',
    '',
    '1. Open the failing run and read the **totals line**, not just the first',
    '   `●`: a batch can fail more than one spec, and one that runs out of',
    '   memory prints no totals at all.',
    '2. Reproduce with the shared runner, a few specs at a time:',
    '   `pnpm test:integration:http:shared ./integration-tests/http/<spec>`',
    '3. A red merge run speaks for every commit since the last green run on',
    '   main, because a newer merge cancels the older run. The comment names them.',
  ].join('\n');
}

/**
 * Called from actions/github-script on a red main push or a red nightly.
 * `env`: { RUN_URL, SHA, EVENT, FAILED }.
 */
async function report({ github, context, core, env }) {
  const { owner, repo } = context.repo;
  const sha = env.SHA || '';
  const runUrl = env.RUN_URL || '';
  const kind = env.EVENT === 'schedule' ? 'schedule' : 'push';
  const failed = parseFailed(env.FAILED);

  // The last green run on main: a merge run for a merge run, a nightly for a
  // nightly (a merge run does not re-run what only the full suite covers).
  let prev = '';
  try {
    const runs = await github.rest.actions.listWorkflowRuns({
      owner, repo, workflow_id: 'test-and-release.yml', branch: 'main', status: 'success', per_page: 20,
    });
    const green = runs.data.workflow_runs.find((r) => (kind === 'schedule' ? r.event === 'schedule' : r.event === 'push' || r.event === 'schedule'));
    prev = (green && green.head_sha) || '';
  } catch (error) {
    core.warning(`could not read the last green run: ${error.message}`);
  }

  let commits = [];
  if (prev && prev !== sha) {
    try {
      const compared = await github.rest.repos.compareCommitsWithBasehead({ owner, repo, basehead: `${prev}...${sha}`, per_page: 100 });
      commits = compared.data.commits.map((c) => ({ sha: c.sha, message: (c.commit.message || '').split('\n')[0] }));
    } catch (error) {
      core.warning(`could not list the commits since ${short(prev)}: ${error.message}`);
    }
  }
  if (!commits.length) commits = [{ sha, message: '' }];

  const prs = new Set();
  for (const commit of commits.slice(-40)) {
    if (/^chore\(release\)/.test(commit.message)) continue;
    try {
      const found = await github.rest.repos.listPullRequestsAssociatedWithCommit({ owner, repo, commit_sha: commit.sha });
      for (const pr of found.data) if (pr.merged_at && pr.base && pr.base.ref === 'main') prs.add(pr.number);
    } catch (error) {
      core.warning(`could not find the pull request of ${short(commit.sha)}: ${error.message}`);
    }
  }
  const prList = [...prs].sort((a, b) => a - b);

  // A missing label makes `issues.create` fail with 422, which would leave the
  // notifier unable to notify. So: make the label, and carry on without it.
  let labels = [LABEL];
  try {
    await github.rest.issues.getLabel({ owner, repo, name: LABEL });
  } catch (error) {
    try {
      await github.rest.issues.createLabel({ owner, repo, name: LABEL, color: 'b60205', description: 'The test run on main is red' });
    } catch (createError) {
      core.warning(`no "${LABEL}" label (${createError.message}): filing without it`);
      labels = [];
    }
  }

  const open = await github.paginate(github.rest.issues.listForRepo, { owner, repo, state: 'open', per_page: 100 });
  let sticky = open.find((i) => !i.pull_request && i.title === TITLE && (i.body || '').includes(MARKER));
  const shared = { kind, owner, repo, sha, prev, commits, prs: prList, failed, runUrl };

  let fresh = failed;
  if (sticky) {
    const merged = mergeFailingBlock(sticky.body, failed, { sha, runUrl });
    fresh = merged.fresh;
    await github.rest.issues.update({ owner, repo, issue_number: sticky.number, body: merged.body });
    if (labels.length) {
      try {
        await github.rest.issues.addLabels({ owner, repo, issue_number: sticky.number, labels });
      } catch (error) {
        core.warning(`could not label #${sticky.number}: ${error.message}`);
      }
    }
    await github.rest.issues.createComment({ owner, repo, issue_number: sticky.number, body: issueComment({ ...shared, fresh }) });
    core.notice(`Updated sticky issue #${sticky.number}`);
  } else {
    const first = issueComment({ ...shared, fresh });
    const { body } = mergeFailingBlock(newIssueBody(first), failed, { sha, runUrl });
    const created = await github.rest.issues.create({ owner, repo, title: TITLE, body, labels });
    sticky = created.data;
    core.notice(`Opened sticky issue #${sticky.number}`);
  }

  // The merged pull requests this run covers: told once per sticky issue.
  if (kind !== 'push') return;
  for (const number of prList) {
    try {
      const comments = await github.paginate(github.rest.issues.listComments, { owner, repo, issue_number: number, per_page: 100 });
      if (comments.some((c) => (c.body || '').includes(PR_MARKER(sticky.number)))) continue;
      await github.rest.issues.createComment({ owner, repo, issue_number: number, body: prComment({ ...shared, issueNumber: sticky.number }) });
    } catch (error) {
      core.warning(`could not comment on #${number}: ${error.message}`);
    }
  }
}

module.exports = { LABEL, MARKER, TITLE, issueComment, mergeFailingBlock, parseFailed, prComment, readFailingBlock, report };
