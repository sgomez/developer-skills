export const meta = {
  name: 'developer',
  description: 'Deliver a spec unattended: sub-issues built in dependency order, in parallel, onto an integration branch; one whole-spec review and fix; then the merge into main',
  whenToUse: 'Launched by the /developer skill once it has resolved the run config. Not for direct use: the skill publishes the context docs and builds args first.',
  phases: [
    { title: 'Plan', detail: 'sub-issues, blockers, tiers, PRs already open' },
    { title: 'Split', detail: 'a spec with no sub-issues: cut it, check nothing is missing, publish them' },
    { title: 'Spec', detail: 'the spec PR: whole-spec review, single fixer, checks gate, merge into main' },
    { title: 'Wrap-up', detail: 'final sweep, close the spec' },
  ],
}

// The /developer orchestrator as code. The old orchestrator was a model that
// woke up on every worker result and re-read its whole context to decide the
// next step; here the decisions are this script's control flow, and a model
// only runs where judgement or a shell is needed. The script has no shell:
// every gh/git call belongs to an agent. Mechanical steps (plan, gate, merge,
// bookkeeping) run on a small model with a context of one prompt; build,
// review and fix get the real workers.
//
// A spec with sub-issues is delivered on an integration branch,
// agent/developer/spec-<N>: each sub-issue is built from its tip and merged into it
// with no checks gate and no review of its own. Reviews one PR at a time
// never see how the sub-issues fit together — two of them each adding their
// own version of a shared helper, a confirmation inside a screen from another
// sub-issue. So the review happens once, on the spec PR (the branch into
// main), and a single fixer acts on it with the whole spec in view. A single
// issue, or one sub-issue on its own, is one change: its PR goes to main and
// its own review is the whole-change review. A local code host or tracker
// keeps that per-PR flow for specs too.
//
// args (built by SKILL.md):
//   spec, sub?          spec issue; sub = deliver only that sub-issue
//   execution           'parallel' | 'sequential'
//   merge               'auto' | 'manual'
//   github              code host is GitHub (gate script, gh defaults)
//   ci                  the code host declares CI on changes
//   localHost           code host is local (LOCAL-HOST.md)
//   localTracker        tracker is local
//   scripts             absolute path of this skill's scripts/ directory
//   root                absolute path of the primary checkout
//   label               the escalation label (ready-for-human)
//   agentLabel          the label of a sub-issue for an agent (ready-for-agent)
//   cap                 concurrent build/review/fix workers (default 3)
//   mergeFix?           PR: run only the merge-fix job on it (the human's
//                       own merge hit a conflict under merge: manual)

const A = args || {}
if (!A.spec || !A.scripts || !A.root) throw new Error('args: spec, scripts and root are required')
const SPEC = A.spec
const LABEL = A.label || 'ready-for-human'
const AGENT_LABEL = A.agentLabel || 'ready-for-agent'
const CAP = A.execution === 'sequential' ? 1 : A.cap || 3
const AUTO = A.merge === 'auto' && !A.localHost
const GATE = !A.localHost && A.ci !== false
const MAX_FIX_CYCLES = 3
const MAX_MERGE_FIXES = 4 // backstop on a main that never stops moving
const SMALL = { model: 'haiku', effort: 'low' }
const STRUCTURED = 'Report through the structured output tool, not a RESULT line.'
// Workers share the session scratchpad and run at once: a fixed file name
// there is read back with another worker's content.
const SCRATCH = 'Temporary files go in a folder of your own, made once with `mktemp -d -p <scratchpad>`: other workers write to the scratchpad at the same time, so a fixed name there can hold their content when you read it back.'
const BARE = 'Every command goes in its own Bash call, exactly as written: no pipes, no `;`/`&&`, no extra flags — permission rules and the merge hook match the bare command.'
const TRACKER = A.localTracker
  ? 'The tracker is local: make tracker writes per docs/agents/issue-tracker.md in this checkout, scoped to `.scratch/`, committed as `chore(tracker): …` (LOCAL-HOST.md).'
  : A.github ? '' : 'Use the operations in docs/agents/issue-tracker.md and docs/agents/code-host.md wherever they differ from the gh commands below.'
const KEEP = A.localHost ? ' --keep-branches' : ''
// Every branch the pipeline creates lives under agent/developer/, named from a
// number alone so any agent can derive it without asking the code host.
const NS = 'agent/developer'
const BRANCH = `${NS}/spec-${SPEC}` // the integration branch
const ISSUE_BRANCH = n => `${NS}/issue-${n}`
const FIX_BRANCH = pr => `${NS}/fix-pr-${pr}` // local only, for fix and merge-fix jobs
const fixGlobs = pr => `--branch "${FIX_BRANCH(pr)}" --branch "${FIX_BRANCH(pr)}-*"`

// ── Schemas ─────────────────────────────────────────────────────────────
const REF = { type: ['integer', 'string'], description: 'PR number (the branch name on a local code host)' }
const PR_STATE = {
  type: 'object',
  properties: { number: REF, isDraft: { type: 'boolean' }, unresolved: { type: 'integer' }, base: { type: 'string' } },
  required: ['number', 'unresolved'],
}
const PLAN = {
  type: 'object',
  properties: {
    error: { type: 'string' },
    mode: { enum: ['spec', 'single', 'sub', 'split'] },
    split: {
      type: 'object',
      description: 'split mode only: sub-issues published so far, of how many',
      properties: { done: { type: 'integer' }, total: { type: 'integer' } },
      required: ['done', 'total'],
    },
    integration: {
      type: 'object',
      description: 'spec mode only: the integration branch and its open PR into main',
      properties: { exists: { type: 'boolean' }, ahead: { type: 'boolean', description: 'the branch has commits main lacks' }, pr: PR_STATE },
      required: ['exists'],
    },
    tickets: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          number: { type: 'integer' },
          title: { type: 'string' },
          labels: { type: 'array', items: { type: 'string' } },
          complex: { type: 'boolean' },
          blockers: { type: 'array', items: { type: 'integer' } },
          integrated: { type: 'boolean', description: 'a PR closing it is already merged into the integration branch' },
          prs: { type: 'array', items: PR_STATE },
        },
        required: ['number', 'title', 'labels', 'complex', 'blockers', 'prs'],
      },
    },
  },
}
const SPLIT = {
  type: 'object',
  properties: {
    status: { enum: ['split', 'single', 'blocked'] },
    complex: { type: 'boolean', description: 'single only: the spec is complex work, by the ## Complexity rules' },
    reason: { type: 'string', description: 'blocked only: the question for the author' },
  },
  required: ['status'],
}
const COVERAGE = {
  type: 'object',
  properties: { gaps: { type: 'array', items: { type: 'string' }, description: 'one line each; empty when the breakdown is right' } },
  required: ['gaps'],
}
const PUBLISHED = {
  type: 'object',
  properties: {
    error: { type: 'string' },
    total: { type: 'integer' },
    created: { type: 'integer' },
    numbers: { type: 'array', items: { type: 'integer' } },
  },
}
const WORK = {
  type: 'object',
  properties: {
    status: { enum: ['pr', 'blocked'] },
    pr: REF,
    url: { type: 'string' },
    reason: { type: 'string' },
    held: { type: 'boolean', description: 'blocked because git says the branch is already used by another worktree' },
    declined: { type: 'array', items: { type: 'string' }, description: 'fix job: each [fix] finding left undone, one line: file:line, the finding, why' },
    empty: { type: 'boolean', description: 'merge-fix: blocked because, merged with the base, the PR has no diff of its own left' },
  },
  required: ['status'],
}
const REVIEW = {
  type: 'object',
  properties: {
    verdict: { enum: ['CLEAN', 'NEEDS_FIXES', 'blocked'] },
    fixes: { type: 'integer', description: 'how many findings the review labelled [fix]' },
    notes: { type: 'array', items: { type: 'string' }, description: 'each [note] finding (nothing the spec needs: that is [blocking]), one line: file:line, what it is, what happens if nobody acts. On a re-review, only the new ones' },
    reason: { type: 'string' },
    noNewCommits: { type: 'boolean', description: 'blocked because nothing landed since the last review' },
    held: { type: 'boolean', description: 'blocked because git says the branch is already used by another worktree' },
  },
  required: ['verdict', 'fixes', 'notes'],
}
const GATE_RESULT = {
  type: 'object',
  properties: {
    verdict: { enum: ['GREEN', 'DIRTY', 'RED_CODE', 'ESCALATE'] },
    url: { type: 'string', description: 'the failing job URL, for RED_CODE' },
    rerunUsed: { type: 'boolean' },
    reason: { type: 'string' },
  },
  required: ['verdict'],
}
const MERGE_RESULT = {
  type: 'object',
  properties: {
    outcome: { enum: ['merged', 'dirty', 'empty', 'escalate'], description: "the merge command's own result: once it merged, merged — bookkeeping failures go in notes" },
    reason: { type: 'string' },
    notes: { type: 'string', description: 'KEPT / WARN lines from the cleanup, verbatim' },
  },
  required: ['outcome'],
}
const NOTES = {
  type: 'object',
  properties: { notes: { type: 'string', description: 'KEPT / WARN / LEFTOVER lines, verbatim; empty when none' } },
  required: ['notes'],
}

// ── Concurrency primitives ──────────────────────────────────────────────
function semaphore(n) {
  let free = n
  const waiting = []
  const release = () => {
    const next = waiting.shift()
    if (next) next()
    else free++
  }
  return {
    async acquire() {
      if (free > 0) free--
      else await new Promise(r => waiting.push(r))
      return release
    },
    async run(fn) {
      const done = await this.acquire()
      try { return await fn() } finally { done() }
    },
  }
}
// Build/review/fix workers share the cap. Gate and merge agents mostly wait
// on CI and do not count — a PR waiting on CI is not a worker.
const workers = semaphore(CAP)
// Merges are strictly serial.
const mergeLock = semaphore(1)
// The conflict queue: at most one merge-fix in flight, and the PR holding the
// queue keeps it until it merges or escalates (MERGE-FIX semantics). FIFO.
const conflictQueue = semaphore(1)
let merges = 0 // this run's merges, to tell a stale base from a wrong resolution

// Agent-written text goes inside double-quoted shell arguments.
const shellSafe = text => String(text).replace(/["`$\\]/g, "'").replace(/\s+/g, ' ').slice(0, 300)
const work = (prompt, opts) => workers.run(() => agent(prompt, opts))
const shortTitle = title => {
  let s = ''
  for (const w of title.split(/\s+/).slice(0, 6)) {
    if ((s + ' ' + w).trim().length > 50) break
    s = (s + ' ' + w).trim()
  }
  return s || title.slice(0, 50)
}

// ── Merge-fix only (the human's conflict under merge: manual) ───────────
// base: the branch the PR merges into. The base is merged into the PR branch,
// never rebased onto: a rebase needs a force-push, which the auto-mode
// classifier refuses as destructive often enough to escalate sub-issues whose
// conflict was already resolved. The PR's diff on the code host stays its own
// work either way.
const MERGE_FIX = (pr, base = 'main') => `MERGE-FIX job. PR #${pr} cannot be merged into ${base} (conflict with a previously merged change). In your worktree get the PR branch per the fix-that-pushes checkout in \`docs/agents/code-host.md\` (GitHub default: \`git fetch origin pull/${pr}/head:${FIX_BRANCH(pr)}\`, then \`git checkout ${FIX_BRANCH(pr)}\` as a separate call — never joined with \`&&\`, which the worktree sandbox refuses; do not use \`gh pr checkout\` or check out the branch by name, another worktree may hold it). If git also refuses \`${FIX_BRANCH(pr)}\`, use \`${FIX_BRANCH(pr)}-merge\` in both commands; never any other name, the cleanup matches on those two.

Then \`git fetch origin ${base}\` and merge \`origin/${base}\` into the branch (\`git merge origin/${base}\`), resolving the conflicts as they come. A merge, never a rebase: the push below must not need force, and the PR's diff stays its own work either way. When the same thing was built twice — on the base and in this PR — keep one, the base's unless the PR's is the one the spec asks for, and move the PR's callers onto it. Only the duplicate goes: everything else the PR brings (its fixes, its tests) stays.

Then \`git diff --stat origin/${base} HEAD\`. Empty → the PR has nothing of its own left: push nothing, report status blocked with empty set, and say what it duplicated.

Run the project checks. Then read the PR's branch name with \`gh pr view ${pr} --json headRefName --jq .headRefName\`, and push with \`git push origin HEAD:<that name>\`: the name written in literally, the command bare in a call of its own — no \`$(…)\`, no pipe, never \`--force\` or \`--force-with-lease\`. On a local code host merge local \`${base}\` instead; committing is publishing, there is nothing to push. ${SCRATCH} ${STRUCTURED}`

if (A.mergeFix) {
  const m = await agent(MERGE_FIX(A.mergeFix), {
    label: `merge-fix #${A.mergeFix}`, agentType: 'developer-skills:code-author', model: 'sonnet', isolation: 'worktree', schema: WORK,
  })
  const c = await agent(
    `Run, as one Bash call, and return its output verbatim in notes:
bash ${A.scripts}/cleanup-worktrees.sh ${fixGlobs(A.mergeFix)}${KEEP} 2>&1 | grep -vE '^(REMOVED|DELETED) '`,
    { label: `cleanup #${A.mergeFix}`, schema: NOTES, ...SMALL },
  )
  return { mergeFix: A.mergeFix, result: m, notes: c?.notes ?? '' }
}

// ── Plan ────────────────────────────────────────────────────────────────
phase('Plan')
const readPlan = label => agent(
  A.github
    ? `Run this one command and return its JSON output as your structured result, field for field (an {"error": …} object goes in error):

bash ${A.scripts}/spec-plan.sh ${SPEC}${A.sub ? ' ' + A.sub : ''}`
    : `Plan /developer's run on issue ${SPEC}${A.sub ? `, sub-issue ${A.sub} only` : ''}, using the Delivery operations in docs/agents/issue-tracker.md and the change operations in docs/agents/code-host.md. Read no more than those operations need.
- mode: "sub" when a sub-issue was given; else "spec" if issue ${SPEC} has sub-issues, "single" if it has none (then the issue itself is the only ticket). More than 50 sub-issues → error "split the spec".
- tickets: each OPEN sub-issue (or the one issue): number, title, labels, complex (its \`## Complexity\` section starts with "complex"), blockers (open issues blocking it, from dependency links and its \`## Blocked by\` section), prs (open changes that close it, each with its count of unresolved review threads and its target branch as base; leave out the change whose source branch is \`${BRANCH}\`), integrated (a change closing it is merged into \`${BRANCH}\`, that merge is not on main yet, and the issue was not reopened after it).
- integration (spec mode only): exists (branch \`${BRANCH}\` exists on the code host), ahead (it has commits main lacks), pr (the open change from \`${BRANCH}\` into main, if any, with the same fields as prs).`,
  { label, phase: 'Plan', schema: PLAN, ...SMALL },
)
let plan = await readPlan('plan')
if (!plan) throw new Error('the plan agent died')
if (plan.error) return { spec: SPEC, error: plan.error }

// ── Split ───────────────────────────────────────────────────────────────
// A spec without sub-issues is cut here, with nobody approving the cut: the
// script checks its shape, a second agent checks it against the spec, and only
// then is anything created. The breakdown stays in .scratch/, so a publish that
// died halfway is finished from it, never delivered as if it were the spec.
async function splitSpec(partial) {
  const file = `${A.root}/.scratch/developer-split-${SPEC}.json`
  const script = `bash ${A.scripts}/split-spec.sh`
  let gaps = []
  for (let round = 1; !partial; round++) {
    const s = await agent(
      `Split spec #${SPEC} into tickets, following ${A.scripts}/../SPLIT.md. Write the breakdown to ${file} and nothing else: no issues, no code, no git writes.

Before reporting split, run \`${script} check ${SPEC} ${file}\` and fix the file until it prints no error.${gaps.length ? `

A reviewer compared your previous breakdown, still in that file, with the spec. Fix what it found; where it is wrong, leave the breakdown as it is:
${gaps.map(g => `- ${g}`).join('\n')}` : ''}`,
      { label: `split #${SPEC}${round > 1 ? ` (${round})` : ''}`, phase: 'Split', schema: SPLIT, model: 'opus' },
    )
    if (!s) return { error: 'the split agent died; nothing was created' }
    if (s.status === 'blocked') return { error: `the spec cannot be split yet: ${s.reason ?? 'no reason given'}` }
    if (s.status === 'single') return { single: true, complex: !!s.complex }
    const c = await agent(
      `Compare the breakdown in ${file} with spec #${SPEC} (\`gh issue view ${SPEC} --json title,body,author,comments\`; only its author's comments count). Agents will build each ticket seeing little else, and nobody else checks this. Change nothing.

Report as gaps only what would make the delivered spec wrong or incomplete:
- a user story, implementation decision or testing decision no ticket covers;
- a ticket that contradicts the spec, builds what it leaves out of scope, or whose \`## Spec extract\` alters a decision or misses one it needs;
- two tickets with no blocking edge between them that need the same new thing, or a ticket that needs another's work and does not say so;
- work only a person can do inside a ticket with \`human: false\`.

Style, granularity and other ways to cut it are not gaps.`,
      { label: `check split #${SPEC}${round > 1 ? ` (${round})` : ''}`, phase: 'Split', schema: COVERAGE, model: 'opus', effort: 'medium' },
    )
    if (!c) return { error: 'the agent checking the split died; nothing was created' }
    gaps = c.gaps
    if (!gaps.length) break
    if (round === 2) return { error: `the split still misses part of the spec; nothing was created: ${gaps.join('; ')}` }
  }
  const p = await agent(
    `Run this one command, with the Bash timeout set to 600000, and return its JSON output as your structured result, field for field (an {"error": …} object goes in error). Never run it twice.

${script} publish ${SPEC} ${file} --agent-label "${AGENT_LABEL}" --human-label "${LABEL}"`,
    { label: `publish split #${SPEC}`, phase: 'Split', schema: PUBLISHED, ...SMALL },
  )
  if (!p || p.error || !p.total) return { error: `publishing the sub-issues failed: ${p?.error ?? 'agent died'}. Nothing was built; run /developer ${SPEC} again to finish it` }
  return { total: p.total, numbers: p.numbers }
}

let split = null
if (plan.mode === 'split') {
  const partial = (plan.split?.total ?? 0) > 0
  const whole = plan.tickets?.[0]
  if (!partial && whole?.labels.includes(LABEL)) {
    plan.mode = 'single' // held by its label below
  } else {
    phase('Split')
    log(partial ? `Spec #${SPEC}: finishing a split that stopped at ${plan.split.done} of ${plan.split.total}` : `Spec #${SPEC} has no sub-issues: splitting it`)
    const r = await splitSpec(partial)
    if (r.error) return { spec: SPEC, error: r.error }
    if (r.single) {
      if (!whole) return { spec: SPEC, error: 'the plan did not return the spec' }
      plan.mode = 'single'
      whole.complex = r.complex
    } else {
      split = { total: r.total, numbers: r.numbers }
      plan = await readPlan('plan after split')
      if (!plan) throw new Error('the plan agent died')
      if (plan.error) return { spec: SPEC, error: plan.error }
      if (plan.mode !== 'spec') return { spec: SPEC, error: `the split published ${r.total} sub-issues but the plan does not see them all; run /developer ${SPEC} again` }
    }
  }
}

const tickets = plan.tickets || []
// The integration branch: specs only, and only on a remote code host — a
// local host or tracker keeps one change per sub-issue into main. Integrated
// sub-issues are closed, so a spec with none left open still has its branch.
const INTEG = plan.mode === 'spec' && !A.localHost && !A.localTracker && (tickets.length > 0 || !!plan.integration?.exists)
const LANDED = INTEG ? 'integrated' : 'merged' // what a blocker must reach before its dependents start
const byNum = {}
for (const t of tickets) byNum[t.number] = t

// Dependency depth, for the execution report's waves; cycles are blocked.
const depth = {}
const cyclic = new Set()
function depthOf(n, path) {
  if (depth[n] !== undefined) return depth[n]
  if (path.includes(n)) { path.slice(path.indexOf(n)).forEach(x => cyclic.add(x)); return 0 }
  const deps = byNum[n].blockers.filter(b => byNum[b])
  const d = 1 + Math.max(0, ...deps.map(b => depthOf(b, [...path, n])))
  depth[n] = d
  return d
}
tickets.forEach(t => depthOf(t.number, []))
log(`Spec #${SPEC}: ${tickets.length} open sub-issue(s), execution=${A.execution}, merge=${AUTO ? 'auto' : 'manual'}${INTEG ? `, integration branch ${BRANCH}` : ''}`)

if (INTEG && !plan.integration?.exists) {
  const b = await agent(
    `Create the integration branch \`${BRANCH}\` on the remote from the current main. ${BARE}

git fetch origin main

git push origin refs/remotes/origin/main:refs/heads/${BRANCH}

Report status pr when the push succeeded (no pr number), blocked quoting the error otherwise.`,
    { label: 'branch', phase: 'Plan', schema: WORK, ...SMALL },
  )
  if (!b || b.status !== 'pr') return { spec: SPEC, error: `could not create ${BRANCH}: ${b?.reason ?? 'agent died'}` }
}

// ── Per sub-issue ───────────────────────────────────────────────────────
const results = {} // number -> outcome record
const cleanupCmd = s =>
  `bash ${A.scripts}/cleanup-worktrees.sh${s.branch ? ` --branch "${s.branch}"` : ''} ${fixGlobs(s.pr ?? 0)} --branch "${ISSUE_BRANCH(s.n)}"${s.head ? ` --sha "${s.head}"` : ''}${KEEP} 2>&1 | grep -vE '^(REMOVED|DELETED) '`

async function finish(s, outcome, reason) {
  s.outcome = outcome
  s.reason = reason || ''
  results[s.n] = s
  return s
}

async function escalate(s, reason) {
  log(`#${s.n} escalated: ${reason}`)
  const c = await agent(
    `Escalate sub-issue #${s.n} of spec #${SPEC}. ${BARE} ${TRACKER}

gh issue edit ${s.n} --add-label "${LABEL}"

gh issue comment ${s.n} --body "Escalated by /developer: ${shellSafe(reason)}. PR: ${s.pr ? '#' + s.pr : 'none'}."
${s.n === SPEC ? '' : `
gh issue comment ${SPEC} --body "Sub-issue #${s.n} escalated: ${shellSafe(reason)}."
`}
Then, as one Bash call (local bookkeeping, not a code-host write):
${cleanupCmd(s)}

Put the cleanup's KEPT/WARN lines in notes. Leave the PR open.`,
    { label: `escalate #${s.n}`, phase: s.phase, schema: NOTES, ...SMALL },
  )
  s.notes = c?.notes ?? ''
  return finish(s, 'escalated', reason)
}

// Local code host: a worker's worktree holds the branch after it ends, so
// clean up between workers or the next one is refused (LOCAL-HOST.md).
async function localCleanup(s) {
  if (!A.localHost) return
  await agent(`Run as one Bash call and return the output verbatim in notes:\n${cleanupCmd(s)}`, {
    label: `cleanup #${s.n}`, phase: s.phase, schema: NOTES, ...SMALL,
  })
}

const REVIEW_PROMPT = pr => `Review PR #${pr} by running the review-pr skill on it — its step 1 plus the repo's \`docs/agents/code-host.md\` give the exact checkout procedure for your worktree; follow them, not memory. Post the review (inline comments + summary) as a single COMMENT submission — never an approval event — and do not mark the PR ready or merge; those are the orchestrator's. ${SCRATCH} ${STRUCTURED}`

const SPEC_PR_NOTE = `\n\nThis PR delivers spec #${SPEC} whole: its sub-issues were built one by one and merged into \`${BRANCH}\` without a review of their own, so this is the only review the spec gets. Review it against the spec issue and every one of its sub-issues, closed ones included: a sub-issue is closed as soon as it is integrated.

Sub-issues that share a mechanism (a hook, a component, a listener, a store) were each checked alone, if at all. Check the combinations: the cases where two of them are active at once, one inside or on top of the other. Confirm each one with a throwaway test you write and run in your worktree, then delete — never commit or push it — and report every combination that misbehaves as [blocking]. Only code resolves a finding: a sub-issue reopened, a \`Closes\` line dropped or a PR body that now promises less leaves it [blocking]. On a re-review, do the same for whatever the fix changed in a shared mechanism: a fix there can break a combination that worked before.`

// What no fixer did ([note] findings, [fix] ones declined or out of cycles)
// goes to the human in the report: nothing the review found is dropped.
const leave = (s, items) => { if (items?.length) s.left = [...(s.left || []), ...items] }

async function review(s, rereview, minor) {
  for (let attempt = 0; ; attempt++) {
    const r = await work(
      (rereview
        ? `${REVIEW_PROMPT(s.pr)}\n\nThis is a re-review after fix cycle ${s.cycles}. The skill's step 2 will scope your diff to what landed since the last review — use that scope, and check every previous finding was really fixed in code.`
        : REVIEW_PROMPT(s.pr)) + (s.isSpec ? SPEC_PR_NOTE : ''),
      {
        label: rereview ? `re-review #${s.pr} (${s.cycles})` : `review #${s.pr}`,
        phase: s.phase,
        agentType: 'developer-skills:diff-reviewer',
        isolation: 'worktree',
        schema: REVIEW,
        // The spec PR's review is the spec's only one: it stays on Opus,
        // but for a look at what the fix of a clean review changed.
        ...(s.isSpec && !minor ? { model: 'opus' } : rereview ? { model: 'sonnet' } : {}),
      },
    )
    await localCleanup(s)
    if (r && r.verdict === 'blocked' && r.held && attempt === 0) {
      await agent(`Run as one Bash call and return the output verbatim in notes:\n${cleanupCmd(s)}`, {
        label: `cleanup #${s.n}`, phase: s.phase, schema: NOTES, ...SMALL,
      })
      continue
    }
    leave(s, r?.notes)
    return r || { verdict: 'blocked', reason: 'reviewer died' }
  }
}

// Fix cycles until a review comes back with nothing to fix. Returns null when
// clean, or the escalation reason. `ci` is a failing job URL when the cycle
// comes from the checks gate rather than a review. `minor` is the count of
// [fix] findings when the last review was CLEAN: they get their fixer too,
// but never escalate, and what it changed is re-reviewed only when nobody
// else will look before the merge (merge: auto).
async function fixUntilClean(s, ci, minor = 0) {
  for (;;) {
    if (minor && s.cycles >= MAX_FIX_CYCLES) {
      leave(s, [`${minor} [fix] finding(s) not done after ${MAX_FIX_CYCLES} fix cycles: see the last review on PR #${s.pr}`])
      return null
    }
    if (s.cycles >= MAX_FIX_CYCLES) return `not clean after ${MAX_FIX_CYCLES} fix cycles`
    s.cycles++
    const extra = ci ? `\n\nThe PR's CI is red: ${ci}. Fix the failing checks too; there may be no review threads at all.` : ''
    ci = null
    let f
    for (let attempt = 0; ; attempt++) {
      f = await work(
        `FIX job. PR #${s.pr}. Run the fix-pr skill to address the review's [blocking] and [fix] findings — its step 1 plus the repo's \`docs/agents/code-host.md\` give the exact checkout procedure for your worktree; follow them, not memory. Your local branch is \`${FIX_BRANCH(s.pr)}\` (\`-r2\`, \`-r3\`… when it is held), not \`fix/pr-${s.pr}\`. Pushing the fixes and replying to the review threads are part of your delegated task. A [blocking] finding is fixed in code or not at all: never narrow the PR to make it go away — no dropping \`Closes\` lines, reopening issues or rewriting the body to promise less. A [fix] finding is work too: do it, or reply on its thread why not and list it in declined. A [blocking] one that is beyond a fix (a sub-issue not built, a feature missing) → report status blocked naming it.${extra} ${SCRATCH} ${STRUCTURED}`,
        {
          label: `fix #${s.pr} (${s.cycles})`, phase: s.phase, agentType: 'developer-skills:code-author',
          model: minor || s.cycles === 1 ? s.tier : 'opus', isolation: 'worktree', schema: WORK,
        },
      )
      await localCleanup(s)
      if (f && f.status === 'blocked' && f.held && attempt === 0) {
        await agent(`Run as one Bash call and return the output verbatim in notes:\n${cleanupCmd(s)}`, {
          label: `cleanup #${s.n}`, phase: s.phase, schema: NOTES, ...SMALL,
        })
        continue
      }
      break
    }
    leave(s, f?.declined)
    if (!f || f.status !== 'pr') {
      const why = `fix cycle ${s.cycles} blocked: ${f?.reason ?? 'worker died'}`
      if (!minor) return why
      leave(s, [`${minor} [fix] finding(s) not done on PR #${s.pr} (${why})`])
      return null
    }
    if (minor && !AUTO) return null
    // A sub-issue on the integration branch has no review of its own: the
    // fix answers threads an earlier run left, and the spec PR's review is
    // the verdict.
    if (s.into === BRANCH) return null
    const r = await review(s, true, minor > 0)
    if (r.verdict === 'CLEAN') {
      s.verdict = 'CLEAN'
      minor = r.fixes || 0
      if (minor) continue
      return null
    }
    // A fixer that declined every [fix] finding pushes nothing.
    if (minor && r.noNewCommits) return null
    // No new commits since the last review: the findings stand, which is
    // this cycle's NEEDS_FIXES.
    if (r.verdict === 'blocked' && !r.noNewCommits) return `re-review blocked: ${r.reason ?? ''}`
    minor = 0
    s.verdict = 'NEEDS_FIXES'
  }
}

function gate(s, rerunUsed) {
  return agent(
    `You run the checks gate for PR #${s.pr} (${s.isSpec ? 'spec' : 'sub-issue'} #${s.n}). Stay in the current directory — the primary checkout. ${BARE} Never read CI logs: the verdict is the whole diagnosis.

1. \`gh pr ready ${s.pr}\` — "already ready" is fine.
2. \`bash ${A.scripts}/checks-gate.sh ${s.pr} --max-wait 540\`, with the Bash timeout set to 600000. It prints one verdict line and its exit code names it:
   - 0 GREEN → verdict GREEN.
   - 12 PENDING → run the gate again; still PENDING on the 7th run → ESCALATE, reason "CI still running after an hour".
   - 11 BEHIND → \`gh pr update-branch ${s.pr}\`, then the gate again. BEHIND straight after an update → ESCALATE.
   - 10 DIRTY → verdict DIRTY.
   - 20 "RED code run=<id> url=<job>" → ${rerunUsed ? 'the one retry is spent: RED_CODE with url=<job>.' : '`gh run rerun <id> --failed`, set rerunUsed, then the gate again; red again → RED_CODE with url=<job>.'}
   - 20 "RED code url=<link>" → RED_CODE with url=<link> (nothing to retry).
   - 21 RED infra…, 13 NO_CHECKS → ESCALATE, reason = the verdict line (the CI cannot run the code).
   - 1 ERROR… → the gate once more; ERROR again → ESCALATE quoting it.
   ${A.github ? '' : 'This host is not GitHub: instead of the script, run the same sequence with the operations in docs/agents/code-host-ci.md (mergeable state, wait for checks to register, wait for them to finish, classify a red), waiting inside an until/for loop — never a command that opens with a bare sleep.'}`,
    { label: `gate #${s.pr}`, phase: s.phase, schema: GATE_RESULT, ...SMALL },
  )
}

// Into the integration branch the sub-issue is closed by hand: \`Closes\` only
// fires on main, and GitHub's sub-issue progress should track the run. The
// spec PR closes the spec and any sub-issue still open — only once its own
// \`Closes\` lines still name them all: a fixer or a human who took one out
// was saying the spec is not complete.
function merge(s) {
  const into = s.into === BRANCH
  const issues = s.isSpec ? [SPEC, ...s.closes] : [s.n]
  const state = issues.map(n => `gh issue view ${n} --json state --jq '"issue=${n} " + .state'`).join('\n')
  const check = s.isSpec
    ? `\`gh pr view ${s.pr} --json closingIssuesReferences --jq '[${issues.join(',')}] - [.closingIssuesReferences[].number] | "missing=" + (map(tostring) | join(","))'\`${A.github ? '' : ' (another host: the issues the change closes, per docs/agents/code-host.md)'}. Anything after \`missing=\` → outcome escalate, reason "the spec PR no longer closes #<those numbers>", stop.`
    : `\`gh pr view ${s.pr} --json files --jq '.files | length'\`${A.github ? '' : ' (another host: the change\'s changed-file count)'}. 0 → outcome empty, stop: the PR has no diff of its own.`
  return agent(
    `Merge PR #${s.pr} (${s.isSpec ? 'spec' : 'sub-issue'} #${s.n}) ${into ? `into the integration branch \`${BRANCH}\`` : 'into main'} and close the books. Stay in the current directory — the primary checkout. ${BARE} ${TRACKER}

0. ${check}
1. ${A.ci === false || into ? `\`gh pr ready ${s.pr}\` ("already ready" is fine), then ` : ''}\`gh pr merge ${s.pr} --merge\` — alone, no \`--delete-branch\`. A conflict (not mergeable) → outcome dirty, stop. Denied, or any other failure → outcome escalate quoting it, stop.
**Once step 1 has merged, the outcome is merged, whatever happens below.** A bookkeeping command that is denied or fails is reported in notes, never as escalate or dirty.
2. \`gh pr view ${s.pr} --json headRefName,headRefOid --jq '.headRefName + " " + .headRefOid'\` — prints <branch> <sha>.
3. The bookkeeping, as one Bash call with <branch> and <sha> written in literally (no \`$(…)\`, no variables):
${into ? '' : state + '\n'}bash ${A.scripts}/cleanup-worktrees.sh --branch "<branch>" ${fixGlobs(s.pr)} --branch "${ISSUE_BRANCH(s.n)}" --sha "<sha>" 2>&1 | grep -vE '^(REMOVED|DELETED) '
git ls-remote --exit-code --heads origin "<branch>" >/dev/null; echo "remote-branch-exit=$?"
Denied → run its lines as separate calls; still denied → say so in notes and go on.
4. ${into ? `\`gh issue close ${s.n} --comment "Integrated into ${BRANCH} by PR #${s.pr}; it reaches main with the spec PR."\` ("already closed" is fine). ` : `Every issue= line not CLOSED → check it once more; still open → \`gh issue close <n> --comment "Delivered by PR #${s.pr}."\`. `}remote-branch-exit=0 → \`git push origin --delete <branch>\` as its own call.
Outcome merged; the cleanup's KEPT/WARN lines, and any bookkeeping step that failed, go in notes.`,
    { label: `merge #${s.pr}`, phase: s.phase, schema: MERGE_RESULT, ...SMALL },
  )
}

async function readyToMerge(s) {
  const c = await agent(
    `Sub-issue #${s.n}'s PR #${s.pr} is clean and stays for the human to merge. ${BARE}

${A.localHost ? '(Local code host: the reviewer already set `Status: ready`; nothing to mark.)' : `gh pr ready ${s.pr}    ("already ready" is fine)`}

Then, as one Bash call (local bookkeeping):
${cleanupCmd(s)}

Put the cleanup's KEPT/WARN lines in notes.`,
    { label: `ready #${s.pr}`, phase: s.phase, schema: NOTES, ...SMALL },
  )
  s.notes = c?.notes ?? ''
  return finish(s, 'ready-to-merge')
}

// The spec PR opens with only its Closes lines; once clean it gets the body the
// human reads before merging. Never worth stopping a delivery for.
async function describeSpecPr(s) {
  const d = await agent(
    `Write the body of spec PR #${s.pr} (integration branch \`${BRANCH}\` into main), for a human deciding whether to merge it. Change nothing but that body: no code, no git writes. ${SCRATCH}${A.github ? '' : ' Use the operations in docs/agents/code-host.md and docs/agents/issue-tracker.md wherever they differ from the gh commands below.'}

1. \`gh pr view ${s.pr} --json body,files,comments,reviews\`. If the body holds more than its "Delivers spec" line and its \`Closes\` lines, someone already wrote it: stop, notes empty.
2. Read the spec (\`gh issue view ${SPEC} --json title,body\`) and the sub-issue PRs (\`gh pr list --state merged --base ${BRANCH} --json number,title,body\`).
3. Write the new body to a file, brief and in the language of the spec:
   - the "Delivers spec" line and every \`Closes\` line, copied exactly from the current body: add none, drop none;
   - \`## Summary\`: what changes, as the smallest view that shows it (a call tree, a file tree, a short diff sketch), not a list of files;
   - \`## Evidence\`: the tests that prove it, from the sub-issue PRs' test plans, and what the review confirmed. Only what those sources say;
   - \`## Merge danger\`: one-way or two-way door (a migration, deleted data or a published contract is one-way), and what breaks if it is wrong;
   - \`## Decisions\`, only if a PR comment starts with "Decision:": each one, in a line.
4. \`gh pr edit ${s.pr} --body-file <file>\`, then read the body back and check every \`Closes\` line is still there; put back any that is not.

notes: empty, or the error if the body could not be written.`,
    { label: `describe #${s.pr}`, phase: s.phase, schema: NOTES, model: 'sonnet', effort: 'low' },
  )
  if (!d || d.notes) log(`spec PR #${s.pr}: body not written (${d?.notes || 'agent died'})`)
}

// Checks gate → serial merge (merge: manual → ready for the human), with the red-CI retry, the fix cycles a code
// red earns, and the conflict queue for DIRTY.
//
// Into the integration branch there is no checks gate: the worker ran the
// project checks before pushing, and the spec PR's gate runs the CI once on
// everything together. Waiting on CI per sub-issue — and again after each
// merge-fix, with the conflict queue held — was most of a run's wall clock.
// A conflict then shows at the merge itself, which takes the same queue.
async function mergePath(s) {
  const base = s.into || 'main'
  const gated = s.into ? false : GATE
  let rerunUsed = false
  let releaseQueue = null
  let fixBase = null // `merges` when the last merge-fix was spawned
  let fixModel = null // the last merge-fix's model: Sonnet first, Opus on a retry
  try {
    for (;;) {
      let v = { verdict: 'GREEN' }
      if (gated) {
        v = await gate(s, rerunUsed)
        if (!v) return escalate(s, 'gate agent died')
        rerunUsed = rerunUsed || !!v.rerunUsed
      }
      if (v.verdict === 'GREEN') {
        if (!AUTO && !s.into) return readyToMerge(s)
        const m = await mergeLock.run(() => merge(s))
        if (!m) return escalate(s, 'merge agent died')
        if (m.outcome === 'merged') {
          merges++
          if (!s.into) s.verdict = 'CLEAN'
          s.notes = m.notes ?? ''
          return finish(s, base === BRANCH ? 'integrated' : 'merged')
        }
        if (m.outcome === 'escalate') return escalate(s, m.reason ?? 'merge failed')
        if (m.outcome === 'empty') return escalate(s, `PR #${s.pr} has no diff of its own against ${base}: #${s.n}'s work is not in it`)
        v = { verdict: 'DIRTY' }
      }
      if (v.verdict === 'ESCALATE') return escalate(s, v.reason ?? 'checks gate')
      if (v.verdict === 'RED_CODE') {
        const why = await fixUntilClean(s, v.url ?? 'unknown job')
        if (why) return escalate(s, why)
        continue
      }
      // DIRTY. Join the conflict queue and gate again from its head: the PR
      // that merged before us often carried the conflict away.
      if (!releaseQueue) {
        if (fixBase === null) log(`#${s.n} PR #${s.pr} conflicts — joining the conflict queue`)
        releaseQueue = await conflictQueue.acquire()
        continue
      }
      // Still conflicting with nothing merged since the last merge-fix: the
      // resolution was wrong. Sonnet's earns one Opus retry; Opus's escalates.
      if (fixBase !== null && fixBase === merges && fixModel === 'opus') return escalate(s, `still conflicting after a merge-fix against an unchanged ${base}`)
      if (s.mergefix >= MAX_MERGE_FIXES) return escalate(s, `${base} kept moving through ${MAX_MERGE_FIXES} merge-fixes`)
      s.mergefix++
      fixBase = merges
      fixModel = s.mergefix === 1 ? 'sonnet' : 'opus'
      const f = await work(MERGE_FIX(s.pr, base), {
        label: `merge-fix #${s.pr} (${s.mergefix})`, phase: s.phase, agentType: 'developer-skills:code-author',
        model: fixModel, isolation: 'worktree', schema: WORK,
      })
      if (f?.empty) return escalate(s, `merged with ${base}, PR #${s.pr} has no diff of its own left: #${s.n}'s work is not in it (${f.reason ?? 'it duplicated the base'})`)
      if (!f || f.status !== 'pr') {
        if (fixModel === 'opus') return escalate(s, `merge-fix blocked: ${f?.reason ?? 'worker died'}`)
        log(`#${s.n} merge-fix on Sonnet blocked — retrying on Opus`)
      }
    }
  } finally {
    if (releaseQueue) releaseQueue()
  }
}

async function deliver(t) {
  const s = {
    n: t.number, tier: t.complex ? 'opus' : 'sonnet', pr: null, verdict: '—', cycles: 0, mergefix: 0,
    wave: depth[t.number], phase: `#${t.number} ${shortTitle(t.title)}`, title: t.title,
    ...(INTEG ? { into: BRANCH } : {}),
  }
  // Step 0 — resume, never rebuild. Still open: an earlier run's merge, or a
  // human's PR into the branch, left it so.
  if (INTEG && t.integrated) {
    const c = await agent(
      `Sub-issue #${s.n} is already integrated into \`${BRANCH}\`. ${BARE} ${TRACKER}

gh issue close ${s.n} --comment "Integrated into ${BRANCH}; it reaches main with the spec PR."

"already closed" is fine. notes: empty, or the error if the close failed.`,
      { label: `close #${s.n}`, phase: s.phase, schema: NOTES, ...SMALL },
    )
    s.notes = c?.notes ?? ''
    results[s.n] = s
    s.outcome = 'integrated'
    return s
  }
  if (t.prs.length > 1) return escalate(s, `${t.prs.length} open PRs claim it; never pick one`)
  let start = 'build'
  if (t.prs.length === 1) {
    s.pr = t.prs[0].number
    s.resumed = true
    if (INTEG && t.prs[0].base && t.prs[0].base !== BRANCH) return escalate(s, `its open PR #${s.pr} targets ${t.prs[0].base}, not the integration branch ${BRANCH}`)
    start = t.prs[0].unresolved > 0 ? 'fix' : 'review'
  }

  if (start === 'build') {
    const b = await work(
      `BUILD job. Spec issue #${SPEC}, sub-issue #${s.n}.
Run the implement-issue skill on the sub-issue, on branch \`${ISSUE_BRANCH(s.n)}\` — that exact name, not the skill's default. If the remote already has it (an earlier attempt whose PR was closed), report blocked naming it; never push over it. The sub-issue's \`## Spec extract\` section carries the spec decisions that apply to it — read the full spec issue only if that section is missing.${INTEG ? `
Base branch: \`${BRANCH}\`, the spec's integration branch, not main. Fetch it, branch from \`origin/${BRANCH}\` and open the PR with \`${BRANCH}\` as its base: wherever the skill says main, read \`${BRANCH}\`. It already holds the sub-issues this one depends on.
Read the spec issue #${SPEC} in full as well, whatever the extract says: the other sub-issues are built in parallel with yours, on the same code, and the spec is what says how they fit together.
Before you push and open the PR, fetch \`${BRANCH}\` again and merge \`origin/${BRANCH}\` into your branch (a merge, never a rebase): sub-issues built alongside yours may have landed since you started. Resolve any conflict, and wherever they added something yours duplicates — a helper, a hook, a component — keep theirs and drop yours. Where your work and theirs now meet (a screen of yours inside one of theirs, or the other way round), make them behave together and test that. Run the checks again after the merge.` : ''}
${SCRATCH} Before you build, check the issue you read is #${s.n} — its \`number\` field, not the file name: anything else is another job's issue.
Whatever deserves a record goes in the PR body. Report only a PR number you have confirmed exists. ${STRUCTURED}`,
      { label: `build #${s.n}`, phase: s.phase, agentType: 'developer-skills:code-author', model: s.tier, isolation: 'worktree', schema: WORK },
    )
    await localCleanup(s)
    if (!b || b.status !== 'pr' || !b.pr) return escalate(s, `build blocked: ${b?.reason ?? 'worker died'}`)
    s.pr = b.pr
  }

  if (INTEG) {
    // No review per sub-issue: the spec PR's review sees them all together.
    // Threads left by an earlier run's review still get their fix.
    if (start === 'fix') {
      const why = await fixUntilClean(s, null)
      if (why) return escalate(s, why)
    }
    return mergePath(s)
  }

  if (start === 'fix') {
    const why = await fixUntilClean(s, null)
    if (why) return escalate(s, why)
  } else {
    const r = await review(s, false)
    if (r.verdict === 'blocked' && r.noNewCommits && s.resumed) {
      s.verdict = 'CLEAN' // everything it raised before is resolved
    } else if (r.verdict === 'blocked') {
      return escalate(s, `review blocked: ${r.reason ?? ''}`)
    } else if (r.verdict === 'NEEDS_FIXES') {
      s.verdict = 'NEEDS_FIXES'
      const why = await fixUntilClean(s, null)
      if (why) return escalate(s, why)
    } else {
      s.verdict = 'CLEAN'
      const why = r.fixes ? await fixUntilClean(s, null, r.fixes) : null
      if (why) return escalate(s, why)
    }
  }

  return mergePath(s)
}

// ── Scheduling ──────────────────────────────────────────────────────────
// A sub-issue starts the moment its blockers inside the spec have merged —
// no waves to wait out. A blocker outside the spec that is still open, a
// dependency cycle, the escalation label, or a blocker that did not merge
// (escalated, ready-to-merge, itself blocked) keeps it out of this run. An
// already integrated one counts as delivered, label or not: that is how a
// human's work on a ready-for-human sub-issue lands.
const started = {}
function deliverWhenReady(t) {
  if (started[t.number]) return started[t.number]
  started[t.number] = (async () => {
    const n = t.number
    const held = r => { results[n] = { n, title: t.title, outcome: 'blocked', reason: r }; return results[n] }
    if (INTEG && t.integrated) return deliver(t)
    if (t.labels.includes(LABEL)) return held(`labelled ${LABEL}`)
    if (cyclic.has(n)) return held('dependency cycle')
    const outside = t.blockers.filter(b => !byNum[b])
    if (outside.length) return held(`blocked by #${outside[0]}`)
    const deps = t.blockers.filter(b => byNum[b])
    const done = await Promise.all(deps.map(b => deliverWhenReady(byNum[b])))
    const stuck = deps.filter((b, i) => done[i].outcome !== LANDED)
    if (stuck.length) return held(`blocked by #${stuck[0]}`)
    return deliver(t)
  })()
  return started[t.number]
}

if (A.execution === 'sequential') {
  // The spec loop: each time, the lowest-numbered sub-issue whose blockers
  // inside the spec are all settled. A cycle is settled by being held.
  const left = [...tickets].sort((a, b) => a.number - b.number)
  while (left.length) {
    const i = left.findIndex(t => cyclic.has(t.number) || t.blockers.every(b => !byNum[b] || results[b]))
    if (i < 0) break
    await deliverWhenReady(left.splice(i, 1)[0])
  }
} else {
  await Promise.all(tickets.map(deliverWhenReady))
}

const all = tickets.map(t => results[t.number])

// ── The spec PR ─────────────────────────────────────────────────────────
// Every sub-issue on the integration branch → open (or resume) the PR into
// main, review it whole, one fixer, then the gate and the merge per policy.
// Anything short of that → the PR stays a draft with no review: reviewing a
// half-delivered spec reports what is missing, which the escalations already
// say. Sub-issues integrated by earlier runs are closed and not in the plan:
// the branch being ahead of main is what says they exist.
let spec = null
if (INTEG && (all.some(s => s.outcome === 'integrated') || plan.integration?.ahead)) {
  phase('Spec')
  const complete = all.every(s => s.outcome === 'integrated')
  const open = plan.integration?.pr
  spec = {
    n: SPEC, isSpec: true, tier: 'opus', pr: open?.number ?? null, verdict: '—', cycles: 0, mergefix: 0,
    wave: '—', phase: 'Spec', title: `spec #${SPEC}`, closes: tickets.map(t => t.number),
  }
  if (!spec.pr) {
    const o = await agent(
      `Open the spec PR: integration branch \`${BRANCH}\` into main, as a draft. ${BARE}

gh issue view ${SPEC} --json title --jq .title

gh pr create --draft --base main --head ${BRANCH} --title "<that title>" --body "Delivers spec #${SPEC}.

${[SPEC, ...spec.closes].map(n => `Closes #${n}`).join('\n')}"

Use the title as printed, with any double quote replaced by a single one. Report status pr with the new PR's number.`,
      { label: 'open spec PR', phase: 'Spec', schema: WORK, ...SMALL },
    )
    if (o && o.status === 'pr' && o.pr) spec.pr = o.pr
  }
  if (!spec.pr) {
    spec.outcome = 'blocked'
    spec.reason = 'could not open the spec PR'
  } else if (!complete) {
    spec.outcome = 'draft'
    spec.reason = 'sub-issues still undelivered: no review, no merge'
  } else {
    await (async () => {
      if (open && open.unresolved > 0) {
        const why = await fixUntilClean(spec, null)
        if (why) return escalate(spec, why)
      } else {
        const r = await review(spec, false)
        if (r.verdict === 'blocked' && !(r.noNewCommits && open)) return escalate(spec, `review blocked: ${r.reason ?? ''}`)
        if (r.verdict === 'NEEDS_FIXES') {
          spec.verdict = 'NEEDS_FIXES'
          const why = await fixUntilClean(spec, null)
          if (why) return escalate(spec, why)
        } else if (r.fixes) {
          const why = await fixUntilClean(spec, null, r.fixes)
          if (why) return escalate(spec, why)
        }
        spec.verdict = 'CLEAN'
      }
      await describeSpecPr(spec)
      return mergePath(spec)
    })()
  }
}

// ── Wrap-up ─────────────────────────────────────────────────────────────
phase('Wrap-up')
// What waits on the human: each sub-issue held by its label, with every
// sub-issue it holds through the blockers.
const reaches = (n, h, seen = new Set()) =>
  !seen.has(n) && seen.add(n) && byNum[n].blockers.some(b => b === h || (byNum[b] && reaches(b, h, seen)))
const forHuman = all
  .filter(s => s.outcome === 'blocked' && s.reason === `labelled ${LABEL}`)
  .map(s => ({ number: s.n, title: s.title, holds: all.filter(o => o.outcome === 'blocked' && o.n !== s.n && reaches(o.n, s.n)).map(o => o.n) }))

const closeSpec = (plan.mode === 'spec' && (!INTEG || spec?.outcome === 'merged')) || (plan.mode === 'sub' && all.some(s => s.outcome === 'merged'))
const sweep = await agent(
  `Close out /developer's run on spec #${SPEC}. ${BARE}

1. One Bash call:
bash ${A.scripts}/cleanup-worktrees.sh --sweep${KEEP} 2>&1 | grep -vE '^(REMOVED|DELETED) '
   Denied → do not retry; report it in notes with \`git worktree list\` output.
${closeSpec ? `2. ${A.github ? `\`gh issue view ${SPEC} --json state --jq .state\` and the state of every sub-issue of #${SPEC} (the GraphQL subIssues listing, or \`gh api repos/{owner}/{repo}/issues/${SPEC}/sub_issues --jq '[.[] | .state]'\`).` : `Per docs/agents/issue-tracker.md: the state of #${SPEC} and of every sub-issue.`} If #${SPEC} is open and **every** sub-issue is closed → close it: \`gh issue close ${SPEC} --comment "Closed by /developer: all sub-issues delivered and merged."\` (or the tracker's operation). ${TRACKER} Say in notes whether it was closed, and which sub-issues are still open.` : ''}

notes: the sweep's final line, every LEFTOVER/KEPT/WARN/HELD/ABORT/WOULD-DELETE line verbatim${closeSpec ? ', then the spec line' : ''}.${closeSpec ? '' : ` Nothing else: this run does not touch spec #${SPEC}, so say nothing about it.`}`,
  { label: 'sweep', phase: 'Wrap-up', schema: NOTES, ...SMALL },
)

return {
  spec: SPEC,
  mode: plan.mode,
  split: split || undefined,
  config: { execution: A.execution, merge: AUTO ? 'auto' : 'manual' },
  subIssues: all.map(s => ({
    number: s.n, title: s.title, blockers: byNum[s.n].blockers, outcome: s.outcome, reason: s.reason || undefined, pr: s.pr || undefined,
    model: s.tier, cycles: s.cycles, mergefix: s.mergefix, wave: s.wave, notes: s.notes || undefined, left: s.left,
  })),
  specPr: spec ? {
    pr: spec.pr || undefined, branch: BRANCH, outcome: spec.outcome, reason: spec.reason || undefined,
    cycles: spec.cycles, mergefix: spec.mergefix, notes: spec.notes || undefined, left: spec.left,
  } : undefined,
  forHuman: forHuman.length ? forHuman : undefined,
  wrapUp: sweep?.notes ?? 'sweep agent died',
}
