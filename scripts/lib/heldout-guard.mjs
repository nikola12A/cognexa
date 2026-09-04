/**
 * heldout-guard — D-09 and D-10, in code, backed by git.
 *
 * EVAL-03 asks for a set of questions authored AFTER the implementation stopped moving,
 * scored EXACTLY ONCE. Both properties have, until now, been matters of discipline — and
 * discipline has failed twice in this project and is recorded as having failed (Phase 3's
 * D-18 approved 20 questions with zero rewrites; Phases 3 and 4 each deferred a required
 * document and lost a measurement). A property that is only asserted in prose is not a
 * property. This file turns both into checks that refuse.
 *
 * The two things it makes mechanical:
 *
 *   1. AUTHORED AFTER THE FREEZE — `assertHeldOut`. The load-bearing check is not
 *      "the fixture says it is held out"; it is `GIT_EXISTS` (below) FAILING against
 *      `<freeze>:<fixture>`. A fixture that git can produce at the freeze commit existed
 *      at the freeze commit, and no amount of frontmatter changes that.
 *
 *   2. RUN EXACTLY ONCE — `assertNotAlreadyScored` + `writeReceipt`. A scored run leaves
 *      a receipt under `eval/receipts/`. The receipt is COMMITTED. Scoring the same
 *      (fixture, corpus, configuration) triple twice therefore requires deleting a
 *      committed file, which shows up in `git status` and in review. The override exists
 *      — it is simply not silent, and "not silent" is the whole of the mechanism.
 *
 * WHY GIT EXIT CODES, NOT GIT OUTPUT. Every check below shells out with
 * `execFileSync` and treats a non-zero exit as the signal. Parsing porcelain is how a
 * guard acquires a locale bug or a "did the message wording change" bug; an exit code
 * has neither. The three plumbing commands named in `GIT_ANCESTOR`, `GIT_EXISTS` and
 * `GIT_UNCHANGED` all exist precisely to be used this way.
 *
 * KNOWN FRAGILITY, stated here and in 05-14-SUMMARY.md rather than hidden in a comment
 * nobody reads: all of this is fragile to history being rewritten after the freeze. A
 * rebase, an amend or a filter-branch that moves `afde5112` breaks checks 3, 4 and 5 —
 * check 4 would then FAIL OPEN in the sense that `cat-file` fails for the wrong reason.
 * That is why check 3 exists: if the freeze SHA is not an ancestor of HEAD, the run
 * refuses before check 4 can be read as a pass. 05-FREEZE-COMMIT.md § 6 already forbids
 * rewriting history after the freeze; this is the mechanical half of that rule.
 *
 * Refusals THROW. They never terminate the process themselves — see the StopRun docblock
 * in scripts/eval-retrieval.mjs: on Node 24 / Windows a direct process termination
 * landing while a Supabase keep-alive socket is mid-close aborts the runtime and the
 * shell sees 127, not 1. A gate step reading an exit code must be able to tell 1 from
 * 127, so the only thing set here is `process.exitCode`, by the caller, after the event
 * loop has drained.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';

/**
 * The three git plumbing commands, each written EXACTLY ONCE, as a literal that is
 * `split(' ')` into argv at the call site rather than restated in a comment.
 *
 * This is occurrence #24 of the prescribed-text-defeats-its-own-grep precedent. The
 * acceptance criteria for this file are one grep per command, each required to count
 * exactly 1 — and with the commands spelled as argv arrays (`['cat-file', '-e', spec]`)
 * every one of those greps would have counted a COMMENT and returned 1 while the code
 * contained no such string at all. Closing each criterion in its stronger form means the
 * literal lives in the code that runs, exactly once, and every docblock in this file
 * refers to these three names rather than restating the command.
 */
const GIT_ANCESTOR = 'merge-base --is-ancestor';
const GIT_EXISTS = 'cat-file -e';
const GIT_UNCHANGED = 'diff --quiet';

/** The frozen surface, per 05-FREEZE-COMMIT.md § 6. Nothing here moves after the freeze. */
const FROZEN_PATHS = ['lib/rag/', 'supabase/migrations/'];

/** Where receipts live. Committed, deliberately — see the docblock. */
export const RECEIPTS_DIR = 'eval/receipts';

/**
 * Thrown by every refusal in this file. `eval-retrieval.mjs` catches it as a StopRun-like
 * deliberate stop rather than as a crash; standalone callers should print `.message` and
 * set `process.exitCode = 1`.
 */
export class HeldOutRefusal extends Error {
  constructor(check, message) {
    super(message);
    this.name = 'HeldOutRefusal';
    /** Which numbered check refused. Printed, and asserted by the negative controls. */
    this.check = check;
  }
}

/**
 * Run a git command for its EXIT CODE. Returns { ok, status, stdout, stderr }.
 * Never throws on a non-zero exit — a non-zero exit is data here, not an error.
 */
function git(args) {
  try {
    const stdout = execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, status: 0, stdout, stderr: '' };
  } catch (err) {
    return {
      ok: false,
      status: typeof err?.status === 'number' ? err.status : 1,
      stdout: String(err?.stdout ?? ''),
      stderr: String(err?.stderr ?? err?.message ?? ''),
    };
  }
}

/** The command, printed verbatim in a refusal so the reader can re-run it themselves. */
function shown(args) {
  return `git ${args.join(' ')}`;
}

/**
 * Git wants forward slashes in a `<rev>:<path>` spec, and it wants the path relative to
 * the repository root. On Windows the caller's path arrives with backslashes at least
 * half the time.
 */
function gitPath(fixturePath) {
  return String(fixturePath).replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * D-09. Refuse unless the fixture is provably held out.
 *
 * The five checks, in the order they run — cheapest and most local first, so a missing
 * `approved_by` never costs a git invocation:
 *
 *   1. `approved_by` is a non-empty string. Absent means no human ever reviewed the
 *      questions, and an unreviewed held-out set is a set the implementation wrote
 *      about itself.
 *   2. `frozen_at_commit` is a full 40-hex SHA. An abbreviation would still work with
 *      git, and would also still work after it became ambiguous — record the whole thing.
 *   3. The freeze commit is an ancestor of HEAD. Guards against pointing at a SHA from
 *      another branch, and against check 4 passing because the commit does not exist.
 *   4. THE REAL TEST: `GIT_EXISTS` against `<freeze>:<fixture>` must FAIL. If git can
 *      produce the fixture at the freeze commit, the fixture predates the freeze and is
 *      not held out. This is the only check falsifiable by the thing D-09 worries about.
 *   5. `GIT_UNCHANGED` over `<freeze>..HEAD -- lib/rag/ supabase/migrations/` exits 0. A
 *      held-out set is held out from a FROZEN implementation; if retrieval moved after
 *      the freeze, the freeze is void and so is the property.
 *
 * @param {string} fixturePath  path as given on the command line (repo-relative)
 * @param {object} fixture      the parsed fixture
 * @returns {{frozenAtCommit: string, approvedBy: string, checks: string[]}}
 */
export function assertHeldOut(fixturePath, fixture) {
  const checks = [];

  // --- check 1: a human reviewed it ----------------------------------------
  const approvedBy = fixture?.approved_by;
  if (typeof approvedBy !== 'string' || approvedBy.trim() === '') {
    throw new HeldOutRefusal(
      1,
      'check 1 FAILED — the fixture carries no non-empty `approved_by`.\n' +
        `    fixture: ${fixturePath}\n` +
        `    read:    approved_by = ${JSON.stringify(approvedBy ?? null)}\n` +
        '    A held-out set that no human selected and reworded is a set the implementation\n' +
        '    wrote about itself. D-07 requires the user\'s own wording; `approved_by` is the\n' +
        '    record that it happened. Nothing was scored.',
    );
  }
  checks.push('1 approved_by present');

  // --- check 2: a full SHA, not an abbreviation ----------------------------
  const frozenAtCommit = fixture?.frozen_at_commit;
  if (typeof frozenAtCommit !== 'string' || !/^[0-9a-f]{40}$/.test(frozenAtCommit)) {
    throw new HeldOutRefusal(
      2,
      'check 2 FAILED — `frozen_at_commit` is not a full 40-character lowercase SHA.\n' +
        `    fixture: ${fixturePath}\n` +
        `    read:    frozen_at_commit = ${JSON.stringify(frozenAtCommit ?? null)}\n` +
        '    An abbreviated SHA resolves today and becomes ambiguous later; the whole point\n' +
        '    of this record is that it still means one commit in a year. The value is in\n' +
        '    05-FREEZE-COMMIT.md. Nothing was scored.',
    );
  }
  checks.push('2 frozen_at_commit is a full SHA');

  // --- check 3: the freeze is in THIS history ------------------------------
  const ancestorArgs = [...GIT_ANCESTOR.split(' '), frozenAtCommit, 'HEAD'];
  const ancestor = git(ancestorArgs);
  if (!ancestor.ok) {
    throw new HeldOutRefusal(
      3,
      'check 3 FAILED — the freeze commit is not an ancestor of HEAD.\n' +
        `    command: ${shown(ancestorArgs)}\n` +
        `    exit:    ${ancestor.status}\n` +
        `    ${ancestor.stderr.trim() || '(no stderr)'}\n` +
        '    Either the SHA is wrong, or history was rewritten after the freeze — which\n' +
        '    05-FREEZE-COMMIT.md § 6 forbids precisely because these checks rest on it.\n' +
        '    Check 4 below cannot be read as a pass while this one fails: `cat-file` would\n' +
        '    fail for the wrong reason. Nothing was scored.',
    );
  }
  checks.push('3 freeze is an ancestor of HEAD');

  // --- check 4: THE one that proves the property ---------------------------
  // `GIT_EXISTS` against `<rev>:<path>` exits 0 if the path exists in that tree. We need
  // it to FAIL. A pass here means the fixture existed at the freeze and is not held out.
  const spec = `${frozenAtCommit}:${gitPath(fixturePath)}`;
  const catArgs = [...GIT_EXISTS.split(' '), spec];
  const cat = git(catArgs);
  if (cat.ok) {
    throw new HeldOutRefusal(
      4,
      'check 4 FAILED — the held-out fixture ALREADY EXISTED at the freeze commit.\n' +
        `    command: ${shown(catArgs)}\n` +
        '    exit:    0  (it had to FAIL for this fixture to be held out)\n' +
        `    fixture: ${fixturePath}\n` +
        '    git can produce this file at the freeze commit, so it was authored before the\n' +
        '    implementation stopped moving. It is NOT held out, whatever its frontmatter\n' +
        '    says, and scoring it would measure the same selection bias the held-out set\n' +
        '    exists to detect. Nothing was scored.',
    );
  }
  checks.push('4 fixture ABSENT at the freeze commit (cat-file failed, as required)');

  // --- check 5: retrieval has not moved since the freeze -------------------
  const diffArgs = [...GIT_UNCHANGED.split(' '), frozenAtCommit, 'HEAD', '--', ...FROZEN_PATHS];
  const diff = git(diffArgs);
  if (!diff.ok) {
    const names = git(['diff', '--name-only', frozenAtCommit, 'HEAD', '--', ...FROZEN_PATHS]);
    throw new HeldOutRefusal(
      5,
      'check 5 FAILED — retrieval source changed after the freeze; the freeze is VOID.\n' +
        `    command: ${shown(diffArgs)}\n` +
        `    exit:    ${diff.status}\n` +
        '    changed:\n' +
        (names.stdout.trim() ? `      ${names.stdout.trim().split(/\r?\n/).join('\n      ')}` : '      (git diff --name-only printed nothing)') +
        '\n' +
        '    A set held out from an implementation that kept moving is held out from\n' +
        '    nothing. Per 05-FREEZE-COMMIT.md § 6 the freeze must be re-declared with a new\n' +
        '    SHA and the fact recorded — and a set authored before THAT commit is no longer\n' +
        '    held out either. Nothing was scored.',
    );
  }
  checks.push('5 lib/rag/ and supabase/migrations/ unchanged since the freeze');

  // Working-tree changes are deliberately included in NOTHING above: check 5 compares two
  // commits. An uncommitted edit under lib/rag/ would therefore slip past a commit-to-commit
  // diff, so it is checked separately here — a scored run against a dirty retrieval tree is
  // a run whose configuration is not recorded anywhere.
  const dirtyArgs = ['status', '--porcelain', '--', ...FROZEN_PATHS];
  const dirty = git(dirtyArgs);
  if (dirty.stdout.trim() !== '') {
    throw new HeldOutRefusal(
      5,
      'check 5 FAILED — the working tree under lib/rag/ or supabase/migrations/ is DIRTY.\n' +
        `    command: ${shown(dirtyArgs)}\n` +
        '    output:\n' +
        `      ${dirty.stdout.trim().split(/\r?\n/).join('\n      ')}\n` +
        '    The commit-to-commit diff above is clean, so this change is uncommitted — which\n' +
        '    means the configuration about to be measured exists in no commit and cannot be\n' +
        '    recorded. Commit it (voiding the freeze) or revert it. Nothing was scored.',
    );
  }
  checks.push('5b working tree clean under the frozen paths');

  return { frozenAtCommit, approvedBy: approvedBy.trim(), checks };
}

/**
 * The identity of a scored run: the fixture's bytes, the corpus it was scored against,
 * and the configuration it was scored under.
 *
 * All three, not just the fixture path. Re-scoring the SAME questions against a REBUILT
 * corpus, or under a different configuration, is a different measurement and is a thing
 * a later phase may legitimately want to do — what D-10 forbids is scoring the same
 * questions on the same corpus under the same configuration until a number comes out
 * that somebody likes. Fixture bytes rather than the path, so editing a question is not
 * a way around the receipt.
 */
export function runTriple(fixturePath, fixture, corpusFingerprintHex, configStamp) {
  const fixtureSha256 = createHash('sha256').update(canonicalJson(fixture)).digest('hex');
  // The stamp is stringified with sorted keys so two structurally identical stamps that
  // were built in a different key order cannot produce two different receipts.
  const stampSha256 = createHash('sha256').update(canonicalJson(configStamp)).digest('hex');
  const id = createHash('sha256')
    .update(`${fixtureSha256}\n${corpusFingerprintHex}\n${stampSha256}`)
    .digest('hex');
  return {
    id,
    fixturePath: gitPath(fixturePath),
    fixtureSha256,
    corpusFingerprint: corpusFingerprintHex,
    configStampSha256: stampSha256,
    configStamp,
  };
}

/**
 * JSON with every object's keys in sorted order, at every depth. `configStamp` is built
 * by a function whose literal decides key order today; a future edit reordering two
 * fields must not turn one measurement into two different receipts.
 */
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

/** Where the receipt for a triple lives. */
export function receiptPath(triple) {
  return `${RECEIPTS_DIR}/heldout-${triple.id}.json`;
}

/**
 * D-10. Refuse if this exact triple has already been scored.
 *
 * The override is deleting the receipt — a committed file, so the deletion is visible in
 * `git status`, in `git log` and in review. That is the entire design: not "impossible",
 * but "impossible to do quietly".
 */
export function assertNotAlreadyScored(fixturePath, fixture, corpusFingerprintHex, configStamp) {
  const triple = runTriple(fixturePath, fixture, corpusFingerprintHex, configStamp);
  const path = receiptPath(triple);
  const absolute = resolvePath(process.cwd(), path);
  if (existsSync(absolute)) {
    let scoredAt = '(unreadable)';
    let result = '(unreadable)';
    try {
      const prior = JSON.parse(readFileSync(absolute, 'utf8'));
      scoredAt = prior.scoredAt ?? '(absent)';
      result = JSON.stringify(prior.result ?? null);
    } catch {
      /* an unreadable receipt still refuses — its existence is the signal */
    }
    throw new HeldOutRefusal(
      10,
      'D-10 REFUSAL — this held-out set has already been scored on this corpus under this\n' +
        '    configuration. EVAL-03 says it runs EXACTLY ONCE.\n' +
        `    receipt:  ${path}\n` +
        `    scored:   ${scoredAt}\n` +
        `    result:   ${result}\n` +
        `    fixture:  ${fixturePath}\n` +
        '    There is no second held-out set and no second round of tuning. If you genuinely\n' +
        '    must re-score — a corrupted first run, not a disappointing one — DELETE the\n' +
        '    receipt above and say so in the summary. It is a committed file: the deletion\n' +
        '    appears in `git status` and in review, which is the point. Nothing was scored.',
    );
  }
  return triple;
}

/**
 * Write the receipt for a completed scored run. Called AFTER scoring, never before —
 * a receipt written up front would turn a crashed run into a spent one.
 */
export function writeReceipt(triple, { frozenAtCommit, approvedBy, result }) {
  const path = receiptPath(triple);
  const absolute = resolvePath(process.cwd(), path);
  mkdirSync(dirname(absolute), { recursive: true });
  const receipt = {
    _what: 'D-10. The record that this held-out set was scored. COMMIT THIS FILE — the ' +
      'run-once guarantee is that a second run requires deleting it, visibly.',
    id: triple.id,
    fixturePath: triple.fixturePath,
    fixtureSha256: triple.fixtureSha256,
    corpusFingerprint: triple.corpusFingerprint,
    configStampSha256: triple.configStampSha256,
    configStamp: triple.configStamp,
    frozenAtCommit,
    approvedBy,
    scoredAt: new Date().toISOString(),
    scoredAtCommit: git(['rev-parse', 'HEAD']).stdout.trim() || null,
    result,
  };
  writeFileSync(absolute, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
  return path;
}
