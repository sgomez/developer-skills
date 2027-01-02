// Regression tests for skills/developer/workflow.js — the scheduler, not the
// agents. Runs the workflow script with fake agent()/phase()/log() whose
// answers come from per-scenario rules, and records what was spawned, in what
// order, and how many ran at once. No network, no model. Run directly:
//
//   node tests/developer-workflow.test.mjs
//
// Exits 0 with a PASS summary, or 1 listing every failed assertion.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(here, '..', 'skills', 'developer', 'workflow.js'), 'utf8')
  .replace(/^export const meta/m, 'const meta')
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor
const body = new AsyncFunction('args', 'agent', 'phase', 'log', source)

let checks = 0, fails = 0, T = ''
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.error(`FAIL [${T}] ${msg}`) } }

const WORKER = /^(build|review|re-review|fix|merge-fix) /
const sleep = ms => new Promise(r => setTimeout(r, ms))

// run(scenario) — scenario.tickets: plan tickets; scenario.mode: the plan's
// mode ('spec' by default: the integration-branch flow; 'single' runs the
// per-PR flow); scenario.integration: the plan's integration object;
// scenario.on(label, prompt, state, opts) may return an answer to override
// the defaults below. The spec PR is #900.
async function run(name, scenario) {
  T = name
  const st = { spawned: [], active: 0, maxActive: 0, merging: 0, maxMerging: 0, mergeFixing: 0, maxMergeFixing: 0, n: {}, logs: [] }
  const agent = async (prompt, opts = {}) => {
    const label = opts.label || ''
    st.spawned.push(label)
    st.n[label] = (st.n[label] || 0) + 1
    const worker = WORKER.test(label)
    if (worker) { st.active++; st.maxActive = Math.max(st.maxActive, st.active) }
    if (label.startsWith('merge ')) { st.merging++; st.maxMerging = Math.max(st.maxMerging, st.merging) }
    if (label.startsWith('merge-fix ')) { st.mergeFixing++; st.maxMergeFixing = Math.max(st.maxMergeFixing, st.mergeFixing) }
    try {
      await sleep(scenario.delay?.(label) ?? 2)
      const custom = scenario.on?.(label, prompt, st, opts)
      if (custom !== undefined) return custom
      const num = Number((label.match(/#(\d+)/) || [])[1])
      if (label === 'plan') return { mode: scenario.mode || 'spec', integration: scenario.integration || { exists: true }, tickets: scenario.tickets }
      if (label === 'branch') return { status: 'pr' }
      if (label === 'open spec PR') return { status: 'pr', pr: 900 }
      if (label.startsWith('build ')) return { status: 'pr', pr: 100 + num }
      if (label.startsWith('review ') || label.startsWith('re-review ')) return { verdict: 'CLEAN' }
      if (label.startsWith('fix ') || label.startsWith('merge-fix ')) return { status: 'pr', pr: num }
      if (label.startsWith('gate ')) return { verdict: 'GREEN' }
      if (label.startsWith('merge ')) return { outcome: 'merged' }
      return { notes: '' }
    } finally {
      if (worker) st.active--
      if (label.startsWith('merge ')) st.merging--
      if (label.startsWith('merge-fix ')) st.mergeFixing--
    }
  }
  const args = {
    spec: 1, execution: 'parallel', merge: 'auto', github: true, ci: true,
    scripts: '/s', root: '/r', ...scenario.args,
  }
  const result = await body(args, agent, () => {}, m => st.logs.push(m))
  const out = Object.fromEntries((result.subIssues || []).map(s => [s.number, s]))
  return { result, out, st, at: label => st.spawned.indexOf(label), spec: result.specPr }
}

const t = (number, extra = {}) => ({ number, title: `Ticket ${number}`, labels: [], complex: false, blockers: [], prs: [], ...extra })

// ── parallel, independent ──────────────────────────────────────────────
{
  const { out, st, spec } = await run('cap-and-serial-merges', {
    tickets: [t(2), t(3), t(4), t(5), t(6)],
    delay: l => (l.startsWith('gate') ? 15 : l.startsWith('merge ') ? 5 : 3),
  })
  ok([2, 3, 4, 5, 6].every(n => out[n].outcome === 'integrated'), 'all five integrated')
  ok(st.maxActive <= 3, `at most 3 workers at once (saw ${st.maxActive})`)
  ok(st.maxActive === 3, `the cap is used (saw ${st.maxActive})`)
  ok(st.maxMerging === 1, `merges strictly serial (saw ${st.maxMerging})`)
  ok(spec.outcome === 'merged' && spec.pr === 900 && spec.branch === 'agent/developer/spec-1', 'the spec PR merged into main')
  ok(!st.n['harvest'] && st.n['sweep'] === 1, 'no harvest, sweep once')
  ok(st.n['describe #900'] === 1 && st.spawned.indexOf('review #900') < st.spawned.indexOf('describe #900') && st.spawned.indexOf('describe #900') < st.spawned.indexOf('merge #900'), 'the spec PR gets its body after the review, before the merge')
}

// ── sequential ─────────────────────────────────────────────────────────
{
  const { out, st, at } = await run('sequential', {
    tickets: [t(3), t(2, { blockers: [3] }), t(4)],
    args: { execution: 'sequential' },
  })
  ok(st.maxActive === 1, `one worker at a time (saw ${st.maxActive})`)
  ok(at('merge #103') < at('build #2'), '#3 integrated before #2 builds')
  ok(at('merge #102') < at('build #4'), 'one sub-issue fully delivered before the next')
  ok(out[4].outcome === 'integrated', '#4 integrated')
  ok(at('merge #104') < at('review #900'), 'the spec review comes after every sub-issue')
}

// ── dependencies ───────────────────────────────────────────────────────
{
  const { out, at } = await run('dependency-waits-for-merge', {
    tickets: [t(2), t(3, { blockers: [2] }), t(4)],
  })
  ok(at('merge #102') < at('build #3'), '#3 builds only after #2 integrated')
  ok(at('build #4') < at('merge #102'), '#4 does not wait for #2')
  ok(out[3].wave === 2 && out[2].wave === 1, 'waves from dependency depth')
}
{
  const { out, st, spec } = await run('escalated-blocker-blocks-dependents', {
    tickets: [t(2), t(3, { blockers: [2] }), t(4, { blockers: [3] })],
    on: l => (l === 'build #2' ? { status: 'blocked', reason: 'spec contradiction' } : undefined),
  })
  ok(out[2].outcome === 'escalated', '#2 escalated')
  ok(st.n['escalate #2'] === 1, 'escalation agent ran')
  ok(out[3].outcome === 'blocked' && /#2/.test(out[3].reason), '#3 blocked by #2')
  ok(out[4].outcome === 'blocked' && /#3/.test(out[4].reason), '#4 blocked by #3')
  ok(!st.n['build #3'] && !st.n['build #4'], 'nothing built on top of it')
  ok(spec === undefined && !st.n['open spec PR'], 'nothing integrated → no spec PR')
}
{
  const { out, st, spec } = await run('outside-blocker-label-and-cycle', {
    tickets: [t(2, { blockers: [99] }), t(3, { labels: ['ready-for-human'] }), t(4, { blockers: [5] }), t(5, { blockers: [4] }), t(6)],
  })
  ok(out[2].outcome === 'blocked' && /#99/.test(out[2].reason), 'open blocker outside the spec holds #2')
  ok(out[3].outcome === 'blocked' && /ready-for-human/.test(out[3].reason), 'escalation label holds #3')
  ok(out[4].outcome === 'blocked' && out[5].outcome === 'blocked', 'a dependency cycle is blocked, not deadlocked')
  ok(out[6].outcome === 'integrated' && st.spawned.filter(l => l.startsWith('build')).length === 1, 'only #6 built')
  ok(spec.outcome === 'draft' && st.n['open spec PR'] === 1, 'a partial spec gets a draft spec PR')
  ok(!st.n['review #900'] && !st.n['merge #900'] && !st.n['describe #900'], 'and no review, no body, no merge')
}

{
  const { spec } = await run('describe-failure-does-not-stop', {
    tickets: [t(2)],
    on: l => (l === 'describe #900' ? null : undefined),
  })
  ok(spec.outcome === 'merged', 'a body that could not be written does not stop the merge')
}

// ── human work ─────────────────────────────────────────────────────────
{
  const { out, st, result } = await run('human-holds-its-dependents', {
    tickets: [t(3, { labels: ['ready-for-human'] }), t(4, { blockers: [3] }), t(5, { blockers: [4] }), t(6)],
  })
  ok(out[4].outcome === 'blocked' && out[5].outcome === 'blocked', 'what depends on human work waits')
  ok(result.forHuman?.length === 1 && result.forHuman[0].number === 3 && result.forHuman[0].holds.join() === '4,5', `forHuman names #3 and what it holds (saw ${JSON.stringify(result.forHuman)})`)
  ok(out[6].outcome === 'integrated' && !st.n['build #3'], 'the rest is delivered, the human sub-issue is not built')
}
{
  const { out, st, result } = await run('human-work-integrated-counts', {
    tickets: [t(3, { labels: ['ready-for-human'], integrated: true }), t(4, { blockers: [3] })],
  })
  ok(out[3].outcome === 'integrated' && st.n['close #3'] === 1 && !st.n['build #3'], 'a labelled sub-issue already integrated is closed, not held')
  ok(out[4].outcome === 'integrated', 'and its dependents start')
  ok(result.forHuman === undefined, 'nothing waits on the human')
}

// ── the integration branch ─────────────────────────────────────────────
{
  const { st, at } = await run('creates-the-integration-branch', {
    tickets: [t(2)], integration: { exists: false },
    on: (l, p) => {
      if (l === 'branch') ok(/refs\/heads\/agent\/developer\/spec-1/.test(p), 'pushes agent/developer/spec-1')
      if (l === 'build #2') ok(/Base branch: `agent\/developer\/spec-1`/.test(p), 'the build is told its base')
      if (l === 'build #2') ok(/on branch `agent\/developer\/issue-2`/.test(p), 'the build is told its branch name')
      if (l === 'build #2') ok(/merge `origin\/agent\/developer\/spec-1` into your branch/.test(p) && /never a rebase/.test(p), 'the build merges the integration tip in before its PR')
      if (l === 'build #2') ok(/Read the spec issue #1 in full/.test(p), 'the build reads the whole spec')
      if (l === 'merge #102') ok(/--branch "agent\/developer\/fix-pr-102" --branch "agent\/developer\/fix-pr-102-\*" --branch "agent\/developer\/issue-2"/.test(p), 'cleanup by exact names, no glob that also hits #1020')
      if (l === 'merge #102') ok(/gh pr ready 102/.test(p), 'an ungated sub-issue PR is marked ready before its merge')
      if (l === 'gate #900') ok(/13 NO_CHECKS → ESCALATE/.test(p), 'no CI on the spec PR escalates')
      if (l === 'merge #102') ok(/gh issue close 2 --comment "Integrated into agent\/developer\/spec-1 by PR #102/.test(p) && /into the integration branch/.test(p), 'integrating closes the sub-issue')
      if (l === 'merge #900') ok(/issue=1 /.test(p) && /issue=2 /.test(p) && /gh issue close/.test(p), 'the spec merge closes the spec and its sub-issues')
      if (l === 'open spec PR') ok(/--base main --head agent\/developer\/spec-1/.test(p) && /Closes #1\nCloses #2/.test(p), 'spec PR closes the spec and every sub-issue')
      return undefined
    },
  })
  ok(at('branch') >= 0 && at('branch') < at('build #2'), 'branch created before any build')
  ok(!st.n['review #102'], 'no review per sub-issue')
}
{
  const { st } = await run('branch-exists', { tickets: [t(2)] })
  ok(!st.n['branch'], 'an existing integration branch is reused')
}
{
  const { result, st } = await run('branch-push-fails', {
    tickets: [t(2)], integration: { exists: false },
    on: l => (l === 'branch' ? { status: 'blocked', reason: 'denied' } : undefined),
  })
  ok(/agent\/developer\/spec-1/.test(result.error) && !st.n['build #2'], 'no branch → stop before building')
}
{
  const models = {}
  const { st, spec } = await run('spec-review-and-single-fixer', {
    tickets: [t(2), t(3)],
    on: (l, p, _s, o) => {
      models[l] = o.model
      if (l === 'review #900') { ok(/delivers spec #1 whole/.test(p), 'the spec review knows what it reviews'); ok(/Check the combinations/.test(p), 'the spec review tests sub-issues together'); return { verdict: 'NEEDS_FIXES' } }
      if (l === 're-review #900 (1)') ok(/whatever the fix changed in a shared mechanism/.test(p), 'the spec re-review checks what the fix changed')
      return undefined
    },
  })
  ok(st.n['fix #900 (1)'] === 1 && st.n['re-review #900 (1)'] === 1, 'one fixer, one re-review')
  ok(models['review #900'] === 'opus' && models['fix #900 (1)'] === 'opus' && models['re-review #900 (1)'] === 'opus', 'the spec review, fix and re-review on Opus')
  ok(spec.outcome === 'merged' && spec.cycles === 1, 'then merged')
  ok(st.n['gate #900'] === 1 && st.n['merge #900'] === 1, 'through the gate')
}
{
  const { st, spec } = await run('spec-review-fix-findings-only', {
    tickets: [t(2)],
    on: (l, p) => {
      if (l === 'review #900') return { verdict: 'CLEAN', fixes: 2 }
      if (l === 'fix #900 (1)') ok(/\[blocking\] and \[fix\] findings/.test(p), 'the fixer is told which findings are its work')
      return undefined
    },
  })
  ok(st.n['fix #900 (1)'] === 1 && st.n['re-review #900 (1)'] === 1, 'merge: auto, CLEAN with [fix] findings → a fixer and a re-review')
  ok(spec.outcome === 'merged' && st.n['gate #900'] === 1, 'then the gate and the merge')
}
{
  const { st, spec } = await run('spec-review-fix-findings-fixer-blocked', {
    tickets: [t(2)],
    on: l => {
      if (l === 'review #900') return { verdict: 'CLEAN', fixes: 1 }
      if (l === 'fix #900 (1)') return { status: 'blocked', reason: 'denied' }
      return undefined
    },
  })
  ok(spec.outcome === 'merged' && !st.n['escalate #1'], 'a stuck fixer for [fix] findings does not stop the merge')
  ok(/1 \[fix\].*denied/.test(spec.left?.join()), 'and they are reported as left')
}
{
  const { st } = await run('spec-review-clean-no-fixes', { tickets: [t(2)] })
  ok(!st.n['fix #900 (1)'], 'CLEAN with no [fix] findings → no fixer')
}
{
  const { st } = await run('single-issue-fix-findings', {
    tickets: [t(2)], mode: 'single',
    on: l => (l === 'review #102' ? { verdict: 'CLEAN', fixes: 3 } : undefined),
  })
  ok(st.n['fix #102 (1)'] === 1 && st.n['re-review #102 (1)'] === 1, 'a single issue gets its [fix] findings fixed too')
}
{
  const { out, st } = await run('manual-fix-findings', {
    tickets: [t(2)], mode: 'single', args: { merge: 'manual' },
    on: l => (l === 'review #102' ? { verdict: 'CLEAN', fixes: 3, notes: ['a.js:1 old bug'] } : l === 'fix #102 (1)' ? { status: 'pr', pr: 102, declined: ['b.js:2 wrong'] } : undefined),
  })
  ok(st.n['fix #102 (1)'] === 1 && !st.n['re-review #102 (1)'], 'merge: manual → fixed, the human is the second look')
  ok(out[2].outcome === 'ready-to-merge' && out[2].left?.join() === 'a.js:1 old bug,b.js:2 wrong', 'notes and declined findings reach the report')
}
{
  const { out, st } = await run('fix-findings-never-converge', {
    tickets: [t(2)], mode: 'single',
    on: l => (/^(re-)?review /.test(l) ? { verdict: 'CLEAN', fixes: 1 } : undefined),
  })
  ok(st.spawned.filter(l => l.startsWith('fix')).length === 3 && out[2].outcome === 'merged', 'three cycles at most, then it merges')
  ok(/not done after 3/.test(out[2].left?.join()), 'and says what is left')
}
{
  const { out } = await run('fix-of-a-clean-review-breaks-something', {
    tickets: [t(2)], mode: 'single',
    on: l => (l === 'review #102' ? { verdict: 'CLEAN', fixes: 1 } : l.startsWith('re-review') ? { verdict: 'NEEDS_FIXES' } : undefined),
  })
  ok(out[2].outcome === 'escalated', 'a blocker the fix introduced never merges')
}
{
  const { out, st } = await run('every-fix-finding-declined', {
    tickets: [t(2)], mode: 'single',
    on: l => (l === 'review #102' ? { verdict: 'CLEAN', fixes: 1 } : l.startsWith('re-review') ? { verdict: 'blocked', noNewCommits: true } : undefined),
  })
  ok(out[2].outcome === 'merged' && !st.n['fix #102 (2)'], 'nothing pushed → still clean')
}
{
  const { st, spec } = await run('spec-pr-resumed', {
    tickets: [t(2, { integrated: true }), t(3)],
    integration: { exists: true, pr: { number: 900, unresolved: 0 } },
  })
  ok(!st.n['build #2'] && !st.n['merge #102'], 'an integrated sub-issue is not rebuilt')
  ok(st.n['close #2'] === 1, 'an integrated sub-issue still open is closed')
  ok(!st.n['open spec PR'] && st.n['review #900'] === 1, 'the open spec PR is reviewed, not reopened')
  ok(spec.outcome === 'merged', 'and merged')
}
{
  const { st, spec } = await run('every-sub-issue-closed', {
    tickets: [], integration: { exists: true, ahead: true, pr: { number: 900, unresolved: 0 } },
  })
  ok(!st.n['branch'] && st.n['review #900'] === 1 && spec.outcome === 'merged', 'all sub-issues closed → the spec PR is still reviewed and merged')
}
{
  const { st, spec } = await run('every-sub-issue-closed-nothing-ahead', {
    tickets: [], integration: { exists: true, ahead: false },
  })
  ok(spec === undefined && !st.n['open spec PR'] && !st.n['branch'], 'a branch with nothing on it → no spec PR')
}
{
  const { st } = await run('spec-pr-resumed-with-threads', {
    tickets: [t(2, { integrated: true })],
    integration: { exists: true, pr: { number: 900, unresolved: 3 } },
  })
  ok(!st.n['review #900'] && st.n['fix #900 (1)'] === 1, 'unresolved threads on the spec PR → fix first')
}
{
  const { out, st } = await run('resume-on-the-integration-branch', {
    tickets: [
      t(2, { prs: [{ number: 50, unresolved: 0, base: 'agent/developer/spec-1' }] }),
      t(3, { prs: [{ number: 60, unresolved: 2, base: 'agent/developer/spec-1' }] }),
      t(4, { prs: [{ number: 70, unresolved: 0 }, { number: 71, unresolved: 0 }] }),
      t(5, { prs: [{ number: 80, unresolved: 0, base: 'main' }] }),
    ],
  })
  ok(!st.n['build #2'] && !st.n['review #50'] && st.n['merge #50'] === 1, 'open PR → straight to the gate and merge')
  ok(st.n['fix #60 (1)'] === 1 && !st.n['re-review #60 (1)'] && out[3].outcome === 'integrated', 'old threads → fix, no re-review')
  ok(out[4].outcome === 'escalated', 'two open PRs → escalate')
  ok(out[5].outcome === 'escalated' && /targets main/.test(out[5].reason), 'a PR into main → escalate, never retarget')
}
{
  const { st } = await run('no-checks-gate-per-sub-issue', { tickets: [t(2), t(3)] })
  ok(!st.n['gate #102'] && !st.n['gate #103'], 'sub-issues merge into the integration branch without a gate')
  ok(st.n['gate #900'] === 1, 'the spec PR is the one gate')
}
{
  const { out, spec, st } = await run('spec-escalation', {
    tickets: [t(2)],
    on: (l, p) => {
      if (l === 'review #900') return { verdict: 'NEEDS_FIXES' }
      if (l.startsWith('re-review #900')) return { verdict: 'NEEDS_FIXES' }
      if (l === 'escalate #1') ok(/gh issue edit 1 /.test(p) && (p.match(/gh issue comment/g) || []).length === 1, 'the spec is labelled and commented once')
      return undefined
    },
  })
  ok(out[2].outcome === 'integrated' && spec.outcome === 'escalated' && spec.cycles === 3, 'spec escalated after 3 cycles')
  ok(st.n['escalate #1'] === 1 && !st.n['merge #900'], 'never merged')
}

// ── merge: manual ──────────────────────────────────────────────────────
const st0 = { fixed: false }
{
  const { out, st, spec } = await run('manual-merge', {
    tickets: [t(2), t(3, { blockers: [2] })],
    args: { merge: 'manual' },
  })
  ok(out[2].outcome === 'integrated' && out[3].outcome === 'integrated', 'sub-issues still integrate on their own')
  ok(st.n['merge #102'] === 1 && st.n['merge #103'] === 1, 'merged into the integration branch')
  ok(spec.outcome === 'ready-to-merge' && st.n['ready #900'] === 1 && !st.n['merge #900'], 'the spec PR waits for the human')
  ok(st.n['gate #900'] === 1 && st.spawned.indexOf('gate #900') < st.spawned.indexOf('ready #900'), 'the spec PR is handed over only after the gate')
  ok(!st.n['gate #102'] && !st.n['gate #103'], 'sub-issues are not gated')
}
{
  const { out, st } = await run('manual-merge-single', {
    mode: 'single', tickets: [t(2)], args: { merge: 'manual' },
  })
  ok(out[2].outcome === 'ready-to-merge', 'a single issue is ready-to-merge')
  ok(st.n['gate #102'] === 1 && !st.spawned.some(l => l.startsWith('merge ')), 'gated, not merged')
  ok(st.n['ready #102'] === 1 && st.n['review #102'] === 1, 'reviewed and marked ready')
}
{
  const { out, st, at } = await run('manual-red-ci-is-fixed', {
    mode: 'single', tickets: [t(2)], args: { merge: 'manual' },
    on: (l, p, s) => (l === 'gate #102' && s.n[l] === 1 ? { verdict: 'RED_CODE', url: 'https://ci/job' } : undefined),
  })
  ok(st.n['fix #102 (1)'] === 1 && st.n['re-review #102 (1)'] === 1 && st.n['gate #102'] === 2, 'red → fixed, re-reviewed, gated again')
  ok(out[2].outcome === 'ready-to-merge' && at('fix #102 (1)') < at('ready #102'), 'handed over once green')
}
{
  const { out, st } = await run('manual-conflict-is-resolved', {
    mode: 'single', tickets: [t(2)], args: { merge: 'manual' },
    on: l => (l === 'gate #102' && !st0.fixed ? { verdict: 'DIRTY' } : l.startsWith('merge-fix') ? void (st0.fixed = true) : undefined),
  })
  ok(st.n['merge-fix #102 (1)'] === 1 && out[2].outcome === 'ready-to-merge', 'conflict resolved, then handed over')
}
{
  const { out, st } = await run('manual-unfixable-ci-escalates', {
    mode: 'single', tickets: [t(2)], args: { merge: 'manual' },
    on: l => (l === 'gate #102' ? { verdict: 'ESCALATE', reason: 'RED infra' } : undefined),
  })
  ok(out[2].outcome === 'escalated' && !st.n['ready #102'], 'never handed over as ready')
}
{
  const { out, st } = await run('manual-without-ci', {
    mode: 'single', tickets: [t(2)], args: { merge: 'manual', ci: false },
  })
  ok(!st.n['gate #102'] && out[2].outcome === 'ready-to-merge', 'no CI → no gate')
}
{
  const { out, st, spec } = await run('local-host-keeps-the-per-pr-flow', {
    tickets: [t(2)],
    args: { merge: 'auto', localHost: true, github: false },
  })
  ok(out[2].outcome === 'ready-to-merge', 'a local code host never merges')
  ok(st.n['review #102'] === 1 && spec === undefined, 'reviewed per PR, no integration branch')
  ok(st.n['cleanup #2'] >= 2, 'cleanup between workers on a local host')
}

// ── resume (per-PR flow) ───────────────────────────────────────────────
{
  const { out, st } = await run('resume', {
    mode: 'single',
    tickets: [
      t(2, { prs: [{ number: 50, unresolved: 0 }] }),
      t(3, { prs: [{ number: 60, unresolved: 2 }] }),
      t(4, { prs: [{ number: 70, unresolved: 0 }, { number: 71, unresolved: 0 }] }),
      t(5, { prs: [{ number: 80, unresolved: 0 }] }),
    ],
    on: l => (l === 'review #80' ? { verdict: 'blocked', noNewCommits: true } : undefined),
  })
  ok(!st.n['build #2'] && st.n['review #50'] === 1, 'open PR, no threads → review, no build')
  ok(!st.n['build #3'] && !st.n['review #60'] && st.n['fix #60 (1)'] === 1, 'unresolved threads → fix cycle 1')
  ok(out[4].outcome === 'escalated' && !st.n['build #4'], 'two open PRs → escalate')
  ok(out[5].outcome === 'merged', 'resumed PR with nothing new to review → clean')
}

// ── fix cycles (per-PR flow) ───────────────────────────────────────────
{
  const { out, st } = await run('three-fix-cycles-then-escalate', {
    mode: 'single',
    tickets: [t(2, { complex: true })],
    on: l => (l.startsWith('review') || l.startsWith('re-review') ? { verdict: 'NEEDS_FIXES' } : undefined),
  })
  ok(out[2].outcome === 'escalated' && out[2].cycles === 3, 'escalated after 3 cycles')
  ok(st.spawned.filter(l => l.startsWith('fix')).length === 3, 'exactly 3 fixers')
}
{
  const models = []
  const { out } = await run('fixer-model-escalates', {
    mode: 'single',
    tickets: [t(2)],
    on: (l, _p, _s, o) => {
      if (l.startsWith('fix')) models.push(o.model)
      if (l === 'review #102' || l === 're-review #102 (1)') return { verdict: 'NEEDS_FIXES' }
      return undefined
    },
  })
  ok(out[2].outcome === 'merged' && out[2].cycles === 2, 'clean on the second cycle')
  ok(models.join() === 'sonnet,opus', `fixer tier sonnet then opus (saw ${models})`)
}
{
  const { out, st } = await run('no-new-commits-is-needs-fixes', {
    mode: 'single',
    tickets: [t(2)],
    on: l => {
      if (l === 'review #102') return { verdict: 'NEEDS_FIXES' }
      if (l === 're-review #102 (1)') return { verdict: 'blocked', noNewCommits: true }
      return undefined
    },
  })
  ok(st.n['fix #102 (2)'] === 1 && out[2].outcome === 'merged', 'findings stand → next cycle')
}
{
  const { out, st } = await run('held-branch-cleans-and-retries-once', {
    mode: 'single',
    tickets: [t(2)],
    on: (l, _p, s) => (l === 'review #102' && s.n[l] === 1 ? { verdict: 'blocked', held: true } : undefined),
  })
  ok(st.n['review #102'] === 2 && st.n['cleanup #2'] === 1 && out[2].outcome === 'merged', 'cleanup + one re-spawn')
}

// ── checks gate ────────────────────────────────────────────────────────
{
  const { out, st } = await run('red-code-earns-a-fix-cycle', {
    mode: 'single',
    tickets: [t(2)],
    on: (l, p, s) => {
      if (l === 'gate #102' && s.n[l] === 1) {
        ok(/gh run rerun/.test(p), 'first gate may retry')
        return { verdict: 'RED_CODE', url: 'https://job/1', rerunUsed: true }
      }
      if (l === 'gate #102') ok(/retry is spent/.test(p), 'second gate may not retry')
      if (l === 'fix #102 (1)') ok(/https:\/\/job\/1/.test(p), 'fixer gets the job URL')
      return undefined
    },
  })
  ok(st.n['fix #102 (1)'] === 1 && st.n['re-review #102 (1)'] === 1, 'fix + re-review')
  ok(out[2].outcome === 'merged', 'then merged')
}
{
  const { out, st } = await run('infra-red-escalates', {
    mode: 'single',
    tickets: [t(2)],
    on: l => (l === 'gate #102' ? { verdict: 'ESCALATE', reason: 'RED infra run=9 reason=startup_failure' } : undefined),
  })
  ok(out[2].outcome === 'escalated' && !st.spawned.some(l => l.startsWith('fix')), 'no fixer on infra-red')
  ok(!st.n['merge #102'], 'never merged on red')
}
{
  const { st } = await run('no-ci-no-gate', { tickets: [t(2)], args: { ci: false } })
  ok(!st.spawned.some(l => l.startsWith('gate')) && st.n['merge #102'] === 1 && st.n['merge #900'] === 1, 'CI: none merges without a gate')
}

// ── conflict queue ─────────────────────────────────────────────────────
{
  // #3 and #4 conflict until each gets its merge-fix. The queue fixes one at
  // a time; #2 and #5 (green throughout) integrate while a merge-fix runs.
  const models = []
  const { out, st } = await run('conflict-queue', {
    tickets: [t(2), t(3), t(4), t(5)],
    delay: l => (l.startsWith('merge-fix') ? 60 : l === 'build #5' ? 40 : 5),
    on: (l, p, s, o) => {
      const pr = Number((l.match(/#(\d+)/) || [])[1])
      if (l.startsWith('merge-fix')) {
        models.push(o.model)
        ok(/git merge origin\/agent\/developer\/spec-1/.test(p) && !/--force/.test(p.replace(/never `--force`[^.]*/, '')), 'a sub-issue merges the integration branch in, no force-push')
      }
      if (l.startsWith('merge #') && (pr === 103 || pr === 104)) {
        const fixes = s.n[`merge-fix #${pr} (1)`] || 0
        return fixes ? { outcome: 'merged' } : { outcome: 'dirty' }
      }
      return undefined
    },
  })
  ok([2, 3, 4, 5].every(n => out[n].outcome === 'integrated'), 'everything integrated')
  ok(st.maxMergeFixing === 1, `one merge-fix alive at most (saw ${st.maxMergeFixing})`)
  ok(st.spawned.filter(l => l.startsWith('merge-fix')).length === 2, 'one merge-fix per conflicting PR')
  ok(models.every(m => m === 'sonnet'), `first merge-fixes on Sonnet (saw ${models})`)
  const fixStart = st.spawned.indexOf('merge-fix #103 (1)')
  ok(fixStart >= 0 && st.spawned.indexOf('merge #105') > fixStart, 'the green sibling integrated while the queue was busy')
  ok(st.logs.some(m => /conflict queue/.test(m)), 'the switch is said out loud')
}
{
  const models = []
  const { out, st } = await run('wrong-resolution-retries-on-opus-then-escalates', {
    tickets: [t(2)],
    on: (l, _p, _s, o) => {
      if (l.startsWith('merge-fix')) models.push(o.model)
      return l === 'merge #102' ? { outcome: 'dirty' } : undefined
    },
  })
  ok(models.join() === 'sonnet,opus', `Sonnet, then one Opus retry (saw ${models})`)
  ok(out[2].outcome === 'escalated' && /unchanged agent\/developer\/spec-1/.test(out[2].reason), 'then escalate')
}
{
  const models = []
  const { out } = await run('blocked-sonnet-merge-fix-retries-on-opus', {
    tickets: [t(2)],
    on: (l, _p, s, o) => {
      if (l.startsWith('merge-fix')) { models.push(o.model); return o.model === 'sonnet' ? { status: 'blocked', reason: 'lost' } : undefined }
      if (l === 'merge #102') return s.n['merge-fix #102 (2)'] ? { outcome: 'merged' } : { outcome: 'dirty' }
      return undefined
    },
  })
  ok(models.join() === 'sonnet,opus' && out[2].outcome === 'integrated', `blocked on Sonnet → Opus → integrated (saw ${models})`)
}
{
  const { spec } = await run('spec-pr-conflict-merges-main-in', {
    tickets: [t(2)],
    on: (l, p, s) => {
      if (l.startsWith('merge-fix #900')) ok(/git merge origin\/main/.test(p) && !/git rebase origin/.test(p), 'the spec PR merges main in, never rebases')
      if (l === 'gate #900') return s.n['merge-fix #900 (1)'] ? { verdict: 'GREEN' } : { verdict: 'DIRTY' }
      return undefined
    },
  })
  ok(spec.outcome === 'merged' && spec.mergefix === 1, 'then merged')
}
{
  const { out, st } = await run('failed-merge-is-a-conflict', {
    tickets: [t(2)],
    on: (l, _p, s) => (l === 'merge #102' && s.n[l] === 1 ? { outcome: 'dirty' } : undefined),
  })
  ok(st.n['merge #102'] === 2 && out[2].outcome === 'integrated', 'gate again from the queue, then integrated')
}

// ── a sub-issue that delivers nothing never passes for delivered ───────
{
  const { out, st, spec } = await run('merge-fix-leaves-nothing-escalates', {
    tickets: [t(2), t(3)],
    on: (l, p) => {
      if (l.startsWith('merge-fix #103')) { ok(/nothing of its own left/.test(p) && /Only the duplicate goes/.test(p), 'the merge-fix checks what is left'); return { status: 'blocked', empty: true, reason: 'it built #2 again' } }
      if (l === 'merge #103') return { outcome: 'dirty' }
      return undefined
    },
  })
  ok(out[3].outcome === 'escalated' && /no diff of its own/.test(out[3].reason), 'escalated, not integrated')
  ok(st.n['merge-fix #103 (1)'] === 1 && !st.n['merge-fix #103 (2)'], 'no Opus retry on an empty PR')
  ok(spec.outcome === 'draft' && !st.n['review #900'], 'the spec stays incomplete')
}
{
  const { out } = await run('empty-pr-at-merge-escalates', {
    tickets: [t(2)],
    on: (l, p) => {
      if (l === 'merge #102') { ok(/--json files/.test(p), 'the merge checks the PR has a diff'); return { outcome: 'empty' } }
      return undefined
    },
  })
  ok(out[2].outcome === 'escalated' && /no diff of its own/.test(out[2].reason), 'an empty PR escalates')
}
{
  const { spec } = await run('spec-merge-checks-its-closes', {
    tickets: [t(2), t(3)],
    on: (l, p) => {
      if (l === 'merge #900') {
        ok(/closingIssuesReferences/.test(p) && /\[1,2,3\] - /.test(p), 'the spec merge checks its Closes against the spec')
        return { outcome: 'escalate', reason: 'the spec PR no longer closes #3' }
      }
      return undefined
    },
  })
  ok(spec.outcome === 'escalated' && /#3/.test(spec.reason), 'a dropped Closes escalates the spec')
}
{
  const { st, spec } = await run('spec-fixer-never-descopes', {
    tickets: [t(2)],
    on: (l, p) => {
      if (l === 'review #900') { ok(/Only code resolves a finding/.test(p), 'the reviewer does not accept a narrowed PR'); return { verdict: 'NEEDS_FIXES' } }
      if (l === 'fix #900 (1)') { ok(/never narrow the PR/.test(p), 'the fixer escalates instead of descoping'); return { status: 'blocked', reason: '#2 not built' } }
      return undefined
    },
  })
  ok(spec.outcome === 'escalated' && !st.n['merge #900'], 'a fixer that cannot fix escalates the spec')
}
{
  const { st, spec, at } = await run('last-review-fix-findings-applied', {
    tickets: [t(2)],
    on: l => {
      if (l === 'review #900') return { verdict: 'NEEDS_FIXES' }
      if (l === 're-review #900 (1)') return { verdict: 'CLEAN', fixes: 1 }
      return undefined
    },
  })
  ok(st.n['fix #900 (2)'] === 1 && st.n['re-review #900 (2)'] === 1, "the clean re-review's [fix] findings get one fixer")
  ok(at('fix #900 (2)') < at('merge #900') && spec.outcome === 'merged', 'before the merge')
}
{
  const prompts = {}
  await run('workers-get-their-own-temp-folder', {
    tickets: [t(2)], mode: 'single',
    on: (l, p) => { prompts[l.split(' ')[0]] = p; return l === 'review #102' ? { verdict: 'NEEDS_FIXES' } : undefined },
  })
  ok(['build', 'review', 'fix'].every(k => /mktemp -d/.test(prompts[k])), 'build, review and fix each make their own temp folder')
  ok(/check the issue you read is #2/.test(prompts.build), 'the build checks it read its own issue')
}

// ── splitting a spec with no sub-issues ────────────────────────────────
{
  const unsplit = (extra = {}) => ({ mode: 'split', split: { done: 0, total: 0 }, tickets: [t(1, extra)] })
  const halfway = { mode: 'split', split: { done: 3, total: 7 }, tickets: [] }
  // answers: first plan, split and check answers by round; the rest is the happy path.
  const splitRun = (name, { first = unsplit(), split = {}, gaps = {}, publish, after } = {}, args) => run(name, {
    tickets: [t(2), t(3)], args,
    on: (l, p) => {
      if (l === 'plan') return first
      if (l === 'plan after split') return after || { mode: 'spec', integration: { exists: true }, tickets: [t(2), t(3)] }
      if (/^split #1/.test(l)) return split[l] || { status: 'split' }
      if (/^check split #1/.test(l)) return { gaps: gaps[l] || [] }
      if (l === 'publish split #1') {
        ok(/split-spec\.sh publish 1 \/r\/\.scratch\/developer-split-1\.json --agent-label "ready-for-agent" --human-label "ready-for-human"/.test(p), 'the publish command is complete')
        return publish || { total: 2, created: 2, numbers: [2, 3] }
      }
      return undefined
    },
  })

  {
    const { result, st, spec, at } = await splitRun('split-then-deliver')
    ok(at('split #1') < at('check split #1') && at('check split #1') < at('publish split #1') && at('publish split #1') < at('build #2'), 'split, check, publish, build')
    ok(spec.outcome === 'merged' && result.split.total === 2, 'delivered, and the result says it was split')
    ok(!st.n['build #1'], 'the spec itself is never built')
  }
  {
    const { st, spec } = await splitRun('gaps-get-one-retry', { gaps: { 'check split #1': ['story 4 has no ticket'] } })
    ok(st.n['split #1 (2)'] === 1 && st.n['publish split #1'] === 1 && spec.outcome === 'merged', 'the gaps go back to the splitter once')
  }
  {
    const { result, st } = await splitRun('gaps-twice-stop', { gaps: { 'check split #1': ['a'], 'check split #1 (2)': ['story 4 has no ticket'] } })
    ok(/story 4/.test(result.error) && !st.n['publish split #1'] && !st.n['build #2'], 'still gaps → nothing created, nothing built')
  }
  {
    const { result, out, st } = await splitRun('small-spec-stays-whole', { split: { 'split #1': { status: 'single', complex: true } } })
    ok(result.mode === 'single' && out[1].outcome === 'merged' && out[1].model === 'opus', 'built as one issue, at its own tier')
    ok(!st.n['check split #1'] && !st.n['publish split #1'] && result.split === undefined, 'nothing published')
  }
  {
    const { result, st } = await splitRun('spec-with-an-open-question', { split: { 'split #1': { status: 'blocked', reason: 'which currency?' } } })
    ok(/which currency/.test(result.error) && st.spawned.length === 2, 'stops with the question')
  }
  {
    const { st, spec } = await splitRun('finishes-a-half-published-split', { first: halfway })
    ok(!st.n['split #1'] && st.n['publish split #1'] === 1 && spec.outcome === 'merged', 'publishes the rest from the saved breakdown, never cuts again')
  }
  {
    const { result, st } = await splitRun('publish-fails', { publish: { error: 'created 1, then ticket 2 of 2 failed' } })
    ok(/created 1/.test(result.error) && !st.n['build #2'] && !st.n['sweep'], 'a failed publish builds nothing')
  }
  {
    const { result, st } = await splitRun('plan-still-sees-it-half-split', { after: halfway })
    ok(!!result.error && !st.n['build #2'], 'nothing is built until the plan sees every sub-issue')
  }
  {
    const { out, st } = await splitRun('labelled-spec-is-held', { first: unsplit({ labels: ['ready-for-human'] }) })
    ok(out[1].outcome === 'blocked' && !st.n['split #1'], 'a spec waiting on the human is not split')
  }
}

// ── merge-fix mode, plan errors ────────────────────────────────────────
{
  const { result, st } = await run('merge-fix-mode', {
    tickets: [], args: { mergeFix: 77 },
    on: (l, _p, _s, o) => { if (l === 'merge-fix #77') ok(o.model === 'sonnet', 'on Sonnet'); return undefined },
  })
  ok(st.spawned.join() === 'merge-fix #77,cleanup #77' && result.mergeFix === 77, 'only the merge-fix job and its cleanup')
}
{
  const { result, st } = await run('plan-error', {
    tickets: [],
    on: l => (l === 'plan' ? { error: 'more than 50 sub-issues: split the spec' } : undefined),
  })
  ok(/split the spec/.test(result.error) && st.spawned.length === 1, 'stops on a plan error')
}

console.log(fails ? `${fails}/${checks} checks FAILED` : `PASS ${checks} checks`)
process.exit(fails ? 1 : 0)
