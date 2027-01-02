# Changelog

All notable changes to this project are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Changes staged on the `next` branch, published as a new version once ready.

Add the `split-spec.sh` rule to your permissions (see the README).

### Added
- **`/developer` splits the spec itself.** On GitHub, a spec with no sub-issues
  is cut into them before building, so `/to-tickets` is no longer a step. Nobody
  approves the cut: a script checks its shape and a second agent checks it
  against the spec before any issue is created. A small spec stays whole. Run
  `/to-tickets` first if you want to approve it.

### Changed
- **A spec without sub-issues is no longer built as one ticket** by default.
- **A half-published split is finished, never delivered** as if it were the
  whole spec.
- **What the spec asks for has to work.** The review now blocks on, and the
  fixer fixes, any bug that stops a user story, even one that was there before.
  If an implementation decision contradicts a story, the story wins and the PR
  says so; a fix that is hard to undo waits for you. `[note]` is only for what
  has nothing to do with the spec.
- **`merge: manual` waits for the CI too.** It used to stop at the review, so a
  PR could be handed over as ready and go red later. Now a red CI or a conflict
  is fixed first, as with `auto`; only the merge is left to you. Runs take as
  long as the CI does.

## [0.30.0] - 2027-01-01

Re-run `/setup-developer-skills` in each repo to refresh its
`docs/agents/issue-tracker.md` and `docs/agents/issue-authoring.md`.

### Added
- **The spec PR explains itself.** Once its review is clean, its body gets a
  summary, the evidence and the merge danger, next to the `Closes` lines it
  already had. A body someone wrote is left alone.
- **The review reads the repo's coding standards** (`CODING_STANDARDS.md`,
  `CONTRIBUTING.md`): a breach is a `[fix]` finding unless the repo says it
  blocks.
- **Mocks must match the real dependency**, both when building and in review.
- **Sub-issues that share a new mechanism get a blocking edge** in the
  issue-authoring rules, so parallel builds stop inventing one version each.

### Changed
- **Nothing the review finds is dropped.** Every finding the change can put
  right is now `[fix]`, smells included, and always gets a fixer, on a single
  issue's PR too (until now only on a spec's). `[note]` is only for what the
  PR cannot fix: a pre-existing bug, a decision of yours. Notes, and any
  `[fix]` the fixer declined or did not reach, are listed in the final
  report, which asks which ones to open as issues. With `merge: auto` what
  the fixer changed is always re-reviewed; with `merge: manual`, only when
  something was blocking.

### Fixed
- **Glossaries reach the workers again.** mattpocock/skills 1.3 renamed
  `CONTEXT.md` to `GLOSSARY.md`, and `/developer` only published the old name.
  It now publishes both, and each context's own `docs/adr/` too.
- **The reviewer reads the issue and PR bodies.** It used `--comments`, which
  without a terminal prints the comments and drops the body.

### Documentation
- `resolving-merge-conflicts` is gone from the dependencies: mattpocock/skills
  removed it.

## [0.29.1] - 2026-12-19

### Fixed
- **Worker terminals now close.** When a worker stopped, its terminal was never
  told: `hc ls` leaves labels out of its output, so the lookup by agent found
  nothing and `build-387` stayed `working` for good. It now asks `hc ls --label`.
- **A spec could reach main with a sub-issue never built.** Parallel workers
  shared the session scratchpad, so one build read another's issue file and
  built the wrong sub-issue. Each worker now keeps its temporary files in a
  folder of its own and checks the issue number it read. Along the way:
  - A sub-issue whose PR is left with no diff of its own, after a merge-fix or
    at the merge, is escalated instead of integrated. A merge-fix keeps the
    PR's other work and drops only the duplicate.
  - A fixer that cannot fix a `[blocking]` finding escalates instead of
    narrowing the PR (dropping a `Closes`, reopening the issue), and the
    re-review no longer counts a narrowed PR as fixed.
  - The spec PR merges only while its `Closes` lines still name the spec and
    every sub-issue. Until now the merge closed them from the run's own list,
    whatever the PR body said.
  - The `[fix]` findings of the spec PR's last clean re-review are applied
    before the merge.
  - A sub-issue counts as integrated only while the merge that closed it is on
    the integration branch and not yet on main, and the issue has not been
    reopened since. A recreated branch or a reopened issue means the work is
    still to do.
  - The final sweep leaves `claude --worktree` sessions alone: it only touches
    worker worktrees (`wf_*`, `agent-*`).

## [0.29.0] - 2026-10-30

### Changed
- **Worker status in herdr-core.** A worker's terminal reports its current
  step as `working` (`Bash npm test`), then its result as `done` (`PR #412`,
  `CLEAN`) or `error` (the reason it blocked), shown for a minute before the
  terminal closes. `hc get build-387` shows it from a plain console.

## [0.28.0] - 2026-10-30

### Added
- **Workers visible in herdr-core.** Run from a herdr-core terminal, each
  `/developer` worker (build, fix, merge-fix, review) opens a child terminal
  named after it (`build-387`, `review-412`) that follows what the worker does,
  and closes when it stops. The herdr app lists them under the Claude terminal.
  A no-op anywhere else.

## [0.27.0] - 2026-10-28

### Added
- **Repo review guide.** `review-pr` reads a `REVIEW.md` at the repo root when
  there is one: the owners' lists of what blocks and what to ignore override
  the generic labels.
- **Root cause on bug fixes.** `implement-issue` adds a `## Root cause`
  section to a bug's PR, and `review-pr` checks the fix acts where the wrong
  value originates rather than guarding the one consumer the issue reported.

### Changed
- **Findings report the class, not the line.** The reviewer names every
  location of a pattern in one finding, and `fix-pr` fixes them all. A
  re-review only reads what changed since the last one, so an instance left
  out of the first review was never reported.
- **Pre-existing bugs never block.** A bug in lines the change does not touch
  is a `[note] pre-existing`, unless the change makes it newly reachable, so
  a fix cycle is no longer spent on code the change did not write.

## [0.26.0] - 2026-10-19

### Added
- **The `/developer` report says what waits on you.** A new `forHuman` result
  lists each sub-issue held by `ready-for-human` and the sub-issues it holds;
  the report turns it into a "Waiting on you" list, with how the human's work
  lands and the reminder to re-run.
- **Mixed tickets are split.** `docs/agents/issue-authoring.md` gains a rule
  for whatever cuts a spec: a ticket is for an agent or for a human, never
  both. A ticket where the agent prepares and the human runs becomes two, the
  human's `Blocked by` the agent's, so `ready-for-human` no longer holds back
  the agent's part. Re-run `/setup-developer-skills` to bring it into a repo.

### Changed
- **Sub-issues close as they integrate.** On the integration branch, `Closes`
  only fires once the spec PR reaches `main`, so GitHub showed every
  sub-issue open until then. The merge into `agent/developer/spec-<N>` now
  closes the sub-issue with a comment, and a re-run closes any sub-issue an
  earlier run integrated. The spec PR's review covers every sub-issue of the
  spec, closed ones included, and a re-run with none left open still reviews
  and merges it: the spec phase starts whenever the integration branch has
  commits `main` lacks.

### Removed
- **The delivery ledger and the discoveries harvest.** `/developer`'s wrap-up
  no longer spawns a harvest agent. Nothing read the ledger's run log once
  triage calibration went, and the discoveries were proposals that were
  rarely applied, so each run paid an extra agent and an unreviewed push to
  `main` for both. Gone with them:
  - the run log in `.scratch/`;
  - the `date` workflow arg;
  - the `## Discoveries` section of PR bodies and fix-pr's discoveries
    comment;
  - code-author's HARVEST job.

  `/setup-developer-skills` offers to retire `docs/agents/delivery-ledger.md`
  and the index rows that point at it. Before it deletes the ledger, it
  offers to distil any `## Local calibration` into `## Complexity` in
  `docs/agents/issue-authoring.md`.
- **`hooks/no-ci-logs-in-orchestrator.sh`.** It protected a main-session
  orchestrator that no longer exists: since the workflow, every agent that
  reads CI runs in its own context. It decided whether a run was in flight
  from a run log that a failed harvest left behind for good, so it blocked
  `gh run view --log-failed` in repos with no run going.

### Fixed
- **Human work on the integration branch was held forever.** The label check
  ran before the integrated one, so a `ready-for-human` sub-issue whose PR was
  already merged into the integration branch stayed held, and the spec PR
  stayed a draft. An integrated sub-issue now counts as delivered, label or
  not.

## [0.25.0] - 2026-10-07

### Changed
- **`/setup-developer-skills` recommends the Claude Code settings; you edit
  them.** It no longer writes `.claude/settings.json` or
  `.claude/settings.local.json`. It prints the rules for your code host,
  explains what each one is for, and lets you choose where they go:
  - the project's shared file;
  - the project's personal file;
  - `~/.claude/settings.json`, to configure every project at once.

  It also lists the entries earlier versions had you add and that nothing
  uses any more, for you to delete:
  - the `autoMode` merge authorization from 0.4 and 0.9–0.10, replaced by
    the merge hook;
  - script rules pinned to one plugin version, which stop matching at the
    next update (use `*` for the version);
  - the copies of the agents that versions up to 0.15 put in
    `.claude/agents/`.
- **Claude Code only.** The pipeline depends on Claude Code's workflows,
  plugin hooks, subagent model tiers and worktree isolation. The README no
  longer documents installing on Google Antigravity (Gemini).
- **`implement-issue` builds red before green, and proves it.** TDD was one
  line among 300, and the builds skipped it: on spec #964 the Opus build wrote
  its tests and its code and ran the tests for the first time at the end, and
  the delivered suite stayed green under every one of five mutations that
  broke behaviour the spec asks for (`/implement-spec`, whose workers load a
  strict TDD skill, caught all five). Every new test is now run and seen
  failing before its code is written; a test green on the first run is
  rewritten, since it cannot fail; a test whose target a change moves is made
  to fail once against a broken version; and the PR's Test plan names the
  test seen red for each criterion. `fix-pr` follows the same rule.
- **The build worker's instructions are a third of what they were, and start
  with what the work is judged on.** A build read some 5,000 words —
  `code-author` plus `implement-issue` — almost all of it harness mechanics
  and field anecdotes, with test quality one line among them, while
  `/implement-spec`'s workers read a short TDD skill and beat it on tests.
  `implement-issue` now opens with the three criteria (does what the spec
  decided and fits the rest of it, every behaviour has a test seen failing,
  smallest change) and the red-before-green loop; the mechanics stay as
  rules without the stories (1,500 words), and `code-author` drops what the
  skill already says (1,100).
- **`/developer` delivers a spec on an integration branch and reviews it
  once, whole.** On spec #964 the per-sub-issue reviews cost 38 % of the run
  and saw none of the defects that cross sub-issues: two parallel PRs each
  added their own version of the shared keyboard hook, and an Escape inside a
  confirmation from one sub-issue closed the screen from another. A single
  whole-spec review over the merged result, given a generic order, found all
  three and proposed the one fix that unifies them.
  - Sub-issues are built from the tip of `agent/developer/spec-<N>` and merged into
    it with no review and no CI wait of their own — the worker runs the
    project checks before pushing. Then the spec PR
    (that branch into `main`, closing the spec and every sub-issue) gets one
    review on Opus, a single fixer, and the gate and merge per the merge
    policy. `merge: manual` now leaves one PR for the human instead of a
    queue; sub-issues reach the integration branch either way.
  - A sub-issue that escalates leaves the spec PR as a draft, unreviewed and
    unmerged. A single issue, a single sub-issue, or a local code host or
    tracker keep the per-PR flow, with its own review.
  - `spec-plan.sh` reports the integration branch, the open spec PR and the
    sub-issues already integrated, so a new session resumes where the last
    one stopped.
  - `implement-issue` and `code-author` take a base branch other than `main`.
  - Every branch `/developer` creates lives under `agent/developer/` and is
    named from a number alone: `issue-<N>` for a build, `spec-<N>` for the
    integration branch, `harvest-<N>`, and the local `fix-pr-<PR>` of fix
    and merge-fix jobs. Any agent can derive a name instead of asking the
    code host — on lab-04 a merge-fix guessed `agent/issue-3` for
    `agent/issue-3-sede-intro-y-escape` and its push was refused. Cleanup
    matches exact names, so PR #12's no longer also matches #120.
    `implement-issue` and `fix-pr` keep their own names when run by hand.
  - `approve-merge.sh` also approves, from the primary checkout, a merge into
    `agent/developer/spec-<N>` in a `merge: manual` repo and before its CI has
    finished: nothing reaches `main` that way, and the spec PR's gate runs
    the CI on everything together. On lab-04, waiting on CI per sub-issue —
    again after each merge-fix, with the conflict queue held — was most of
    a 100-minute run; the development itself took 24.
  - `/setup-developer-skills` offers to keep the repo's CI off changes into
    `agent/developer/spec-*` (`branches-ignore` on GitHub, a `workflow: rules:`
    entry on GitLab), showing each edit and applying only what the user
    accepts: nobody waits on that CI, but it still burns runner time.
  - `review-pr` checks for tests that would still pass with the behaviour
    they name broken.
  - `review-pr` labels every finding `[blocking]`, `[fix]` or `[note]`.
    `[fix]` is for what does not stop the merge but should not land as is —
    a duplicated mechanism, a test that does not test what it names — and
    `fix-pr` does it as it does `[blocking]`; `[note]` is left alone. A
    CLEAN spec PR review with `[fix]` findings gets one fixer with no
    re-review before the gate. On lab-04 the spec review left a private copy
    of the keyboard hook and a test that cannot fail as notes, and the fixer
    acted on the one blocking finding alone. Outside the spec PR a `[fix]`
    does not start a fix cycle of its own.
  - On a spec, each build reads the whole spec, not just its extract, and
    merges the integration branch's tip into its own branch before opening
    its PR: what landed while it worked is reused, not duplicated, and
    where its screens meet another sub-issue's it makes them work together.
    On lab-05 sub-issues #7 and #8, built side by side, each wrote its own
    `useActionKeys`; the two landed without a conflict and the spec PR did
    not compile. `/implement-spec`, whose result was better, asks its
    implementers for that same merge.
  - The spec PR's review checks combinations: where sub-issues share a
    mechanism, the cases with two of them active at once, each confirmed
    with a throwaway test. Its re-review does the same for whatever the fix
    changed in a shared mechanism — on lab-05 the fixer's merge of the two
    hooks let an inline confirmation answer keys meant for a dialog opened
    on top of it, and the re-review only checked the findings were gone.
  - A new hook, `approve-push.sh`, approves a fix or merge-fix worker's
    `git push origin HEAD:agent/developer/<spec|issue>-<N>` — exact form,
    no force, from a linked worktree on `agent/developer/fix-pr-<PR>`, and
    only onto that PR's own head branch. On lab-05 the auto-mode classifier
    denied the spec PR fixer's push as "Modify Shared Resources", after
    letting the same push through on lab-04: the spec escalated with its
    fix committed and never published.
  - Merge-fixes run on Sonnet; a second one on the same PR, or a retry after
    a blocked or wrong resolution, runs on Opus. They merge the base into
    the PR branch instead of rebasing, so they never force-push: the
    auto-mode classifier refused force-pushes as destructive and escalated
    sub-issues whose conflict was already resolved.
  - `/setup-developer-skills` says what each merge policy now authorizes —
    sub-issues reach the integration branch unattended under `manual` too —
    and its code-host templates name the integration branch as a base. It
    adds a permission for the push that creates that branch. **Repos set up
    before this version** keep working, but their `developer-defaults.md`
    and `code-host.md` describe the old flow: re-run
    `/setup-developer-skills`, or edit them by hand, so the authorization
    on record matches what the pipeline does, and add the
    `git push origin refs/remotes/origin/main:refs/heads/agent/developer/spec-*`
    allow rule.
- **`/developer` runs as a dynamic workflow.** The orchestrator was a model
  that woke on every worker result and re-read its whole context to choose
  the next step: on spec #964 that was 120 turns and 11 M tokens, a third of
  the run, for decisions that are plain control flow. They now are:
  `skills/developer/workflow.js` holds the dependency order, the
  three-worker cap, fix cycles, the checks gate, serial merges, the conflict
  queue, escalation and the wrap-up. Models run only where judgement or a
  shell is needed — the same workers for build, review and fix, and Haiku
  agents with a one-prompt context for planning, gating, merging and
  bookkeeping. `SKILL.md` is now a launcher: publish the context docs,
  resolve the run config, launch the workflow, report its result.
  - A sub-issue starts the moment its own blockers merge, instead of waiting
    for the rest of its wave.
  - The new `scripts/spec-plan.sh` does mode detection, the blocker check and
    the per-sub-issue resume probe in one read-only call that prints JSON.
  - `checks-gate.sh` takes `--max-wait <seconds>`, so a caller limited to
    ten-minute calls re-runs it on `PENDING` while keeping the command shape
    the permission rule matches.
  - `RESUME.md` and `MERGE-FIX.md` are gone: a session resumes with the
    workflow's `resumeFromRunId`, a new one re-plans from the code host, and
    the merge-fix job lives in the workflow (launch it with `mergeFix: <PR>`
    for a conflict on the human's own merge).
  - Requires dynamic workflows (`/config`). `/setup-developer-skills` now
    allows `Workflow`, `checks-gate.sh` and `spec-plan.sh`.
  - `tests/developer-workflow.test.mjs` runs the script with fake agents and
    checks the scheduling: the cap, dependency order, serial merges, one
    merge-fix at a time with green siblings merging past it, resume,
    escalation.
- **The orchestrator costs a fraction of what it did.** Measured on a
  seven-ticket spec, the orchestrator alone read 10 M tokens — 37 % of the
  run — over 99 turns, each one re-reading a context that started at 45 k
  because the skill was 1,140 lines. Its workers' reports were already one
  line; the cost was its own size times its own turns. Now:
  - `SKILL.md` is 45 % shorter. The resume procedure moved to `RESUME.md`
    and the conflict queue to `MERGE-FIX.md`, both read only when needed,
    and the field anecdotes and the rules that repeated the body are gone.
  - The checks gate is one call on GitHub: the new
    `scripts/checks-gate.sh <PR>`, run in the background, probes
    mergeability, waits for the checks and classifies a red, then prints a
    single verdict (`GREEN`, `BEHIND`, `DIRTY`, `NO_CHECKS`, `PENDING`,
    `RED code …`, `RED infra …`). The red path used to take up to seven
    turns. It is read-only, so re-runs, updates and merges stay bare
    commands. Allow it like `cleanup-worktrees.sh` (see the README). On the
    way it closes three holes: a run re-run to green is no longer judged by
    its old failed attempt, checks that sit queued with no runner are
    infra-red instead of an hour's wait, and a code-red in any failing
    workflow outranks an infra-red in another.
  - On GitHub the orchestrator no longer reads `docs/agents/code-host-ci.md`.
    Anything a repo added there for its readers (lanes to ignore, known
    flakes) still reaches the workers, but not the gate.
  - A repo whose `code-host.md` says `CI: none` skips the gate again, as the
    template always promised, instead of waiting minutes for checks that
    never come.
  - Closing a merged sub-issue is one call: issue check, worktree cleanup,
    remote-branch probe and ledger row together.
- **Siblings are no longer refreshed after every merge.** Updating every
  open wave PR whenever one merged re-ran CI on all of them each time — with
  #1, #2 and #3 green together, #2 and #3 ran again after #1, and #2 a third
  time after #3. Now a PR is touched only at its own gate: updated once if
  GitHub reports it `BEHIND` (repos that require up-to-date branches),
  otherwise merged on the CI it already passed. The trade-off: a conflict
  with a just-merged sibling now shows up at that PR's own gate rather than
  right after the merge, and on a repo that does not require up-to-date
  branches a semantic clash between two green PRs surfaces in `main`'s CI.
- The CI annex templates now say to keep repo-specific CI guidance in the
  testing docs: every reader of the annex pays for all of it.

- **A green checks gate merges without an extra turn.** The gate runs in
  the background, and its completion notification carries the exit code but
  not the output — so every gate cost the orchestrator one more turn just to
  read its line (10 turns, about 10% of its tokens, on a seven-PR spec).
  `checks-gate.sh` now exits with a code per verdict (0 `GREEN`, 10 `DIRTY`,
  11 `BEHIND`, 12 `PENDING`, 13 `NO_CHECKS`, 20 `RED code`, 21 `RED infra`),
  and on 0 the orchestrator merges in the same turn.
- **The conflict queue no longer holds green PRs.** Once one PR of a wave
  conflicted, every other unmerged PR waited behind its merge-fix, even ones
  already green that conflicted with nothing — ten minutes and a repeated
  gate in the measured run. Only the PRs that conflict queue now; a sibling
  whose gate says `GREEN` merges at once, merge-fix running or not, and a
  `main` moved by the run's own merges no longer counts as a stale base.

### Fixed
- **Workers stop losing turns to command shapes the worktree sandbox
  refuses.** Every `git fetch … && git checkout …` the workers were shown —
  in `code-author`, `fix-pr`, the merge-fix prompt and the code-host
  templates — is now two separate commands, the only shape the sandbox
  accepts. And the push is now an explicit rule in `implement-issue` and
  `fix-pr`: bare, in its own call, with the maximum timeout. In a measured
  batch a third of the builders' pushes were refused for carrying
  `> log; echo $?`, and half of those retried as `| tail`, which loses the
  exit code. Repos set up earlier carry the `&&` form in
  `docs/agents/code-host.md`: re-run `/setup-developer-skills`, or split it
  by hand.
- **A re-review no longer mistakes the fixer's thread replies for a review.**
  GitHub stores each reply to a review thread as a review object with an
  empty body, pinned to the head at reply time — and the fixer replies after
  pushing, so the "last reviewed revision" came back as the fix commit and
  the re-review reported `blocked reason=no new commits since the last
  review`, which the orchestrator read as `NEEDS_FIXES` and spent a fix cycle
  on commits nobody had reviewed. The read-the-last-reviewed-revision
  operation now skips empty-bodied reviews (every real review carries a
  summary), and the orchestrator checks the PR head actually stood still
  during the fix pass before trusting that blocked — if it moved, it
  escalates instead. Repos set up earlier carry the old query in
  `docs/agents/code-host.md`: re-run `/setup-developer-skills`, or add
  `and (.body // "") != ""` to the `select` there by hand.

- **The unattended merge is no longer handed to the auto-mode classifier.**
  The orchestrator chained `gh pr merge <PR> --merge 2>&1 | head -3; gh issue
  view …`, as Context economy told it to cap every command — and the merge
  hook only approves the bare command, so the classifier saw the merge and
  denied it. Every code-host write the orchestrator runs (`gh pr merge`,
  `gh pr ready`, `gh pr update-branch`, `git push origin --delete`) is now a
  bare command in its own Bash call, exempt from the output cap, with its
  verification in a separate call.

### Documentation
- The README covers the hooks the plugin ships and the three settings scopes,
  and lists dynamic workflows among the requirements. `tdd` moves from
  recommended to optional, since `implement-issue` carries its own
  red-before-green loop.

## [0.24.0] - 2026-09-19

### Changed
- **Triage is gone: a ticket carries its own complexity.** The `dispatcher`
  agent and the pipeline's Triage step are removed. `/to-tickets` now rates
  every child as it cuts the spec — a `## Complexity` section (`standard` or
  `complex`, with one line of why), required by the issue-authoring
  templates and shown in the breakdown the human approves — and the
  orchestrator reads that one section to pick the build's model:
  `complex` → `opus`, anything else or no section at all → `sonnet`. Whoever
  cut the spec already knows how hard each piece is; paying a worker to
  re-derive it before every wave bought a spawn, a codebase read and a
  round trip for one word. With it go everything that existed only for
  triage: the `oversized` verdict, the `oversized` knob in
  `developer-defaults.md` and the `--build-oversized` flag (a ticket too big
  for one builder is split by the cut, not detected afterwards), the
  dispatcher's `hints=` in the build prompt, and the `## Local calibration`
  the harvest maintained for it — the delivery ledger keeps its run log.
  `/to-tickets` only learns the rule from the repo's docs, so re-run
  `/setup-developer-skills` to add it to an existing repo's
  `docs/agents/issue-authoring.md` and to the pointer in `issue-tracker.md`
  that sends splitters there. The same re-run retires what triage left in the
  repo (see Fixed).
- **A build loads `implement-issue` before anything else, and reads its issue
  once.** The code-author's BUILD steps had it fetch the sub-issue itself
  before running the skill, which then fetched it again — and the
  `gh issue view --comments` both showed comes back empty with exit 0 inside
  the worktree sandbox, so every build in a measured run re-fetched it four
  or five times. The agent now runs the skill first, and the skill reads the
  issue with `--json title,body,comments` into a file.
- **No full local gate before a push that runs it anyway.** When the repo's
  pre-push hook runs the typecheck and the full suite, `implement-issue` and
  `fix-pr` skip their explicit final run and lint gate and let the push be
  that run — measured builds paid 80–125 s for the suite and then the same
  gate again inside `git push`. The writing formatter still runs; a hook only
  checks.
- **Long commands get the long timeout up front.** A push behind a gate-running
  hook outlasts the Bash tool's 2-minute default, was moved to the background,
  and the worker then slept a fixed 121 s blind per push. The code-author and
  both skills now ask for `timeout: 600000` on those calls.
- **`fix-pr` no longer waits for CI after pushing.** The orchestrator's checks
  gate already waits on that CI, re-runs a flaky job once and sends a new fix
  job if it stays red; a measured fixer spent 11 minutes watching the checks
  and 15 calls on the log of a flaky run instead. Push, reply, report.

### Fixed
- **`/setup-developer-skills` removes what a dropped feature left in the
  repo.** Re-running it after the triage removal added `## Complexity` but
  kept the ledger's `## Local calibration` (520 lines in one repo), the index
  row routing complexity scoring to it and any `oversized:` knob — its own
  rule to leave the repo's prose alone protected them. A new step retires
  them from a fixed list, after confirmation, and first offers to distil the
  calibration's tier heuristics into `issue-authoring.md`'s `## Complexity`,
  where the splitter now makes that call.
- **`plugin-mode.sh` now reaches project-scoped installs, and says which
  commit each one runs.** A project that installs the plugin in its own scope
  wins over the user-wide install, and `dev`/`next`/`refresh` only ever
  reinstalled the user-wide one — so a project kept loading the cycle it was
  first installed at while `refresh` reported everything current (a measured
  `/developer` run executed `0.21.0-next` two releases later). Every mode now
  updates each live project install, prunes the entries left behind by
  project directories that no longer exist (worktrees, mostly — one repo had
  39; `installed_plugins.json` is backed up first), and `status`/`refresh`
  list every install with the commit it came from, marked `current` or
  `STALE`.
- **Every commit on `next` is its own version.** A new `.githooks/pre-commit`
  stamps the `-next` pre-release with the commit's UTC time
  (`0.24.0-next.20260918143210`), inside the commit itself, so the installer
  and `claude plugin update` see each commit as new instead of one version per
  cycle. Enable it once per clone with `git config core.hooksPath .githooks`;
  a bare release version is left alone.

## [0.23.0] - 2026-09-09

### Changed
- **Triage now scores a whole wave in one dispatcher spawn.** Every spawn
  costs the orchestrator roughly 750 tokens of prompt, launch metadata and
  result notification whatever it carries — and a triage spawn carried one
  word. The Triage step now batches the wave's members into a single
  `dispatcher` (at most 5 issues a spawn; a larger wave takes a second batch),
  and the dispatcher scores one or more issues per run, emitting one
  `RESULT issue=… ` line each. Sequential mode uses the same prompt with a
  list of one. A member whose line never arrives falls through to the existing
  malformed-result default (build at `opus`) instead of earning a second
  spawn.
- **The dispatcher's scoring argument gets a 15-word budget instead of a
  ban.** Removing `reason=` outright made things worse, not better: the field
  went away and the justification moved in front of the `RESULT` lines, where
  it is not parseable and not optional — one field triage notification went
  from 405 to 537 tokens. The line now ends in a capped `why=<max 15 words>`,
  the only place a scoring argument may go, and the orchestrator restates the
  cap in every spawn prompt (the last thing the worker reads) before dropping
  the field. A prohibition with no outlet redirects the pressure; a budget
  bounds it.
- **The dispatcher's `RESULT` line drops `reason=`.** The field held its
  scoring argument, and nothing read it: the orchestrator parses the score,
  forwards `hints` to the builder and discards the rest, so the reason was
  paid for in the orchestrator's context and delivered to no one. The
  `oversized` escalation comment no longer quotes it either — the fault lines
  in `hints=` were always the part a human needed. A no-split veto now opens
  `hints=` with `no-split directive:` instead of explaining itself in prose.
- **The board is the progress report; the orchestrator no longer narrates
  beside it.** A spec run used to announce each wave, print a triage table of
  the tier every sub-issue drew, and repeat a running "N of M merged" tally —
  all of it a second, staler copy of what the task list already shows live.
  Between the run-config line and the wrap-up the default output is now
  nothing. Six things are still said, each in a line or two: the resolved
  config, a resume's recovery, a switch into the conflict queue, how to merge
  the first time a PR lands ready-to-merge, anything that stops the run or
  needs the human, and any direct answer the user asks for.
- **The orchestrator's progress board now carries short labels, not full
  issue titles.** The harness re-injects the whole task list into the
  orchestrator's context on a timer, so every character of every subject is
  re-read many times over a run: on a 25 sub-issue spec, a board of full
  titles cost more over two hours than all of the run's spawn traffic put
  together. Board subjects are now `#<N> <short>` — the title trimmed to
  about six words — and the same `<short>` is reused for the
  ready-to-merge / escalated / blocked renames. The number was always the
  identifier; the words are a label.

- **`implement-issue` reads each file once and caps noisy command output.**
  Forensics on a field build showed 58% of the worker's tool traffic was
  re-reading source it had already read — one test file seven times — and a
  further 28% was uncapped `cargo test` output at ~15k characters a call. The
  skill now says: read a file whole once and return to it with `grep -n` or
  `sed -n`, never re-read to confirm an edit the harness already echoed,
  prefer fewer and larger edits, and keep the output of any command whose
  toolchain has no quiet reporter out of context (see the redirect-and-read-
  the-exit-code rule below).
- **A red check invalidates that check, and nothing else.** `review-pr` used
  to treat any red CI as a reason to fall back to a full local run: in a
  measured review a change came back red on formatting alone and the reviewer
  reinstalled dependencies and re-ran the lint gate, clippy and the whole
  suite locally, all of which CI had reported green for that exact head sha.
  Checks CI reports green are now answered; only the red one is the reviewer's
  problem.
- **The reviewer no longer waits on a pipeline that is still running.** A
  pending check used to send `review-pr` either into a poll loop or into a
  local suite run; in a measured review the poll held a worker slot for 64
  seconds of a 4-minute review, and the orchestrator's checks gate then waited
  on that same CI again before merging. A still-running check now means:
  review the diff, report the verdict, and name the pending checks and head
  sha in the summary. The local run stays what it always should have been —
  the fallback for a repo with no CI at all.

- **The repo's own way of reading code is binding, and exploration is
  batched.** Two builds in the same run had the same zone maps and the same
  index command: one read the map whole, batched `outline`+`grep` lookups into
  single calls and explored in 2m30s; the other truncated its index with
  `| head -2`, silenced the error with `2>/dev/null`, got nothing, fell back to
  `cat` and spent 7m40s on ~60 one-question calls. `implement-issue` and
  `review-pr` now say that a repo-prescribed map or index command is
  obligatory rather than advisory, give a `grep -n`-over-definitions fallback
  for repos with neither, require batching several lookups per call, and
  forbid truncating an index or silencing its errors — an empty index means a
  wrong invocation, not permission to grep blind.

### Fixed
- **A noisy gate is redirected to a file and judged by its exit code, never
  piped into `tail`.** The pipe throws away the status and hands back whatever
  printed last, which on a multi-step recipe is the next step's output: a
  field build ran `just check-changed 2>&1 | tail -60`, got a bundle listing
  and a coverage table, could not tell whether the gate had passed, and re-ran
  the whole thing three more times — 2m32s and 16,000 characters to recover
  one bit it had already computed. `implement-issue` now prescribes
  `> /tmp/check.log 2>&1; echo "exit=$?"` with a grep over the log on failure,
  and says outright that a green gate is never re-run to confirm it.
- **`review-pr`'s checkout no longer folds the worktree check into the git
  command.** The gated one-liner it prescribed — `[ … ] || { …; exit 1; }`
  ahead of `git fetch && git checkout` — is a shape the worktree sandbox
  refuses to verify, so every review spent three failed calls and ~30 seconds
  before falling back to the bare checkout. The step now reads the
  `git rev-parse` answer, decides between calls, and runs `git fetch` and
  `git checkout --detach` as plain separate commands.
- **Format before committing, so a formatter never becomes a review finding.**
  `implement-issue` and `fix-pr` now run the project's formatter as part of the
  pre-commit gate, instead of letting whitespace land in the change and come
  back as a review round trip.
- **Workers stop burning turns on `cd <worktree>; …` commands the harness
  refuses.** A worktree-isolated agent already has the worktree as its cwd,
  but the guard cannot attribute a `cd …; cmd` compound to it and refuses the
  whole call ("what it runs cannot be shown not to be git"), so thread
  replies and other `gh api --method POST` calls were retried verbatim, over
  and over. `code-author` and `diff-reviewer` now list the `cd` prefix among
  the command shapes the sandbox eats, with the fix (drop the prefix) next to
  the error text.
- **The dispatcher no longer writes a preamble before its `RESULT` lines.**
  It is the rule the workers break most often and the most expensive one to
  break — a worker's final message lands in the orchestrator's context whole
  and stays there for the rest of the run, and one field triage notification
  ran 405 tokens to deliver a 20-token score. The agent now states that cost
  where the output format is defined and again in its rules.
- **The checks gate no longer streams `gh pr checks --watch` into the
  orchestrator's context.** `--watch` repaints a progress table every ten
  seconds, and all of it landed in the transcript to deliver one exit code.
  The gate now discards both streams and reads the failing checks back with
  `--json` only when the exit code says there are any.
- **A standing bounded-output rule for the orchestrator.** Context economy and
  the rules list now require every command it runs to print a projection
  (`--json`/`--jq`, `head`) rather than a blob, and to cap `2>&1` on any probe
  that might be malformed — one mis-escaped `gh pr list --search` dumped the
  command's entire help text, 4k tokens, into a field run.

## [0.22.0] - 2026-09-02

### Added
- **The worker agents now carry the worktree sandbox's failure modes.** Inside
  a worktree the harness checks every Bash command stays in it, and two of its
  failure modes read as data rather than as errors: output piped to a consumer
  that stops early (`gh … | head`, and `gh issue view --comments` with no pipe
  at all) comes back **empty with exit 0**, and a chained `cmd_a && cmd_b` or
  an inline multi-path heredoc is refused outright. A worker that read the
  empty output as "no data" drew the wrong conclusion on its first command.
  `code-author`, `diff-reviewer` and `dispatcher` now state the symptom and
  the way around it (redirect to a file, split the chain, run the script by
  path). This is harness behaviour, identical in every repo — it ships with
  the agents, and `/setup-developer-skills` now says out loud that it does not
  belong in a repo's `docs/agents/code-host.md`.

### Changed
- **Contract docs are now a short core plus deferred annexes.** Every worker
  read `docs/agents/code-host.md` and `docs/agents/issue-tracker.md` whole in
  its first turn, before looking at a line of code — and most of what it paid
  for belonged to one phase it would often never reach. The CI mechanics (wait
  for the checks, read the ones recorded for a head sha, tell a code-red from
  an infra-red) move to a new **`docs/agents/code-host-ci.md`**, opened only at
  the checks gate; the rules for *creating* child issues (the native sub-issue
  link, the mandatory `## Spec extract` section) move to a new
  **`docs/agents/issue-authoring.md`**, read by `/to-tickets` and never by the
  delivery pipeline. The four skills and the three worker agents now say the
  annexes are **deferred, not optional** — read at the step that names them,
  never up front — and the steps that do need them say so on the spot. Without
  that half the split saves nothing: a worker that opens both files anyway has
  only gained a hop. `/setup-developer-skills` writes the annexes, offers to
  split an existing unsplit doc (verbatim: a relocation, not a rewrite), and
  carries the rule that keeps it from regrowing — core files stay under ~100
  lines, and phase-specific prose the repo adds later goes in the annex, not
  in the file every worker opens first.
- **Every worker agent now declares its `tools`.** `dispatcher` already did;
  `code-author` and `diff-reviewer` were inheriting the full set, MCP servers
  and `Agent` included, so a worker could spawn workers and a reviewer carried
  the same write surface as a builder. `code-author` gets the builder set plus
  `WebFetch`/`WebSearch` (implementing against an external library means
  reading its docs); `diff-reviewer` gets `Edit` rather than `Write` — the one
  file it may legitimately touch is a local code host's change file, and that
  is an append to an existing file. `diff-reviewer` also says out loud that
  the list is not a sandbox: it holds `Bash`, so read-only stays a rule it
  keeps, not a wall. The real isolation is still the worktree.

## [0.21.0] - 2026-09-01

### Added
- **The `oversized` knob and its `--build-oversized` flag.** A ticket triage
  scores too big is no longer a dead end that only a mid-run label edit can
  reopen. The knob joins `execution` and `merge` in
  `docs/agents/developer-defaults.md` (factory default `escalate`, unchanged
  behaviour); `oversized: build` — or `--build-oversized` for one run — builds
  the ticket at `opus` instead, taking triage's fault lines as the builder's
  order of work. Setup asks for it as its third question, recommending
  `escalate`.
- **`mergefix=<n>` in every ledger row.** `cycles=` prices the ticket being
  hard; the new field prices the *wave* being expensive, and only it lets a
  later calibration say "this spec's tickets all rewrite the same files —
  deliver the next one sequentially". Three of six PRs in one field run needed
  a merge-fix and the row schema had nowhere to say so, so the lesson lived in
  the chat summary and died there. The wrap-up's table and its
  parallel-was-expensive line read the same field.
- **The author's no-split directive vetoes an `oversized` verdict.** A body
  that says in so many words that the ticket ships as one unit ("deliberately
  indivisible", "no dividir") caps the dispatcher at `complex`/`opus`, fault
  lines still attached, with the veto named in `reason=`. The orchestrator
  makes the same check before escalating, so a triage that missed the
  directive does not cost a round trip. It is the one place a triage verdict
  is overruled, and only in that direction.

### Changed
- **A re-review reads the fix pass, not the whole change again.** `review-pr`
  now opens with a scope step: it asks the code host which revision the last
  review was submitted against and diffs from there (`git diff <sha>..HEAD`),
  falling back to the full `origin/main...HEAD` on a first review or a
  rewritten branch. The full diff stays readable as context, but untouched
  code is out of bounds for new findings — it was already reviewed. What
  replaces the re-read is a mandatory check that every previous finding was
  really fixed in code, and a `blocked` verdict when a fix pass pushed
  nothing at all. A three-cycle PR used to pay for four full reviews of the
  same change.
- **Re-reviews run on sonnet.** The first review is discovery across the whole
  change and keeps `diff-reviewer`'s pinned opus; the fix cycle's re-review is
  verification of a diff the skill has already scoped down, and the
  orchestrator now spawns it with `model: "sonnet"`.
- **All three code-host templates carry a read-the-last-reviewed-revision
  operation** — GitHub's review `commit_id`, GitLab's positioned-discussion
  `head_sha`, and a new `Reviewed at <sha>` line the local host writes at the
  top of each `## Review N` section.
- **The agent docs are read-only to a delivery run.** The harvest used to
  fold PR discoveries into `AGENTS.md` and anything under `docs/agents/`, then
  push straight to `main`: a sonnet worker rewriting the instructions every
  future run obeys, with no review anywhere in the path — the one class of
  change with more leverage than code, and the only one that skipped the
  reviewer. It now writes `docs/agents/delivery-ledger.md` and nothing else
  (the dispatcher reads that one back, so it is state, not instructions), and
  the discoveries land in `.scratch/developer-discoveries-<spec>.md` as
  proposals the wrap-up summary lists for a human to apply. `RESULT
  docs=<updated|none>` becomes `discoveries=<n>`.
- **Setup declares itself the owner of those docs**, and is told to update
  them against the templates without rewriting the repo's own prose — a stale
  sentence gets reported, not silently corrected. New guidance to keep
  perishable facts (an issue's state today) out of files whose next reader
  will try to fix them.
- **The `Other` code-host checklist names the new operation.** A custom host
  written from scratch by setup was the one shape that could miss
  read-the-last-reviewed-revision and so review the whole change every cycle,
  for good.

### Fixed
- **`scripts/plugin-mode.sh refresh` was dead in `next` mode — a whole
  cycle's commits never reached the install.** It matched the CLI's rendered
  `Source:` line (`Git (https://…git@next)`) against the string passed to
  `marketplace add` (`…git#next`), so next mode classified as prod: `refresh`
  exited *"Not in dev or next mode"* and `status` reported **PROD** for a
  correctly configured next install. Mode is now read from the source's
  substance (repo, plus an `@`/`#` branch marker), never character for
  character. Field evidence: a 3½-hour `/developer` run on the `0.21.0-next`
  build was byte-identical to `v0.20.0` — every change below and above it in
  this section was tested by nothing.
- **`plugin-mode.sh` now says what is actually loaded.** `dev`, `next`,
  `refresh` and `status` diff the installed copy against the tree it should
  mirror (this checkout, or `origin/<branch>`) and print `STALE` with the
  differing files, and next mode warns when local `next` is ahead of origin —
  what it installs comes from GitHub, so an unpushed commit is not in it. The
  static `X.Y.Z-next` version could never carry this: it is the same string
  all cycle, which is exactly why a stale install looked healthy.
- **A conflicting PR is no longer diagnosed as a CI that cannot start.** The
  Merge step's checks gate now reads `mergeStateStatus` *before* waiting for
  checks: a `DIRTY` branch gets no checks from the host, so the wait could
  only spend its five minutes and arrive at `no checks reported` — which the
  infra-red rule reads as an un-startable CI, escalating the sub-issue and
  **ending the run**. Two PRs hit it in one field run (spec #994) and only the
  orchestrator improvising past its own instructions saved them. The
  mergeability read is now a declared code-host operation (GitHub and GitLab
  templates), and infra-red applies only to a branch the gate confirmed was
  mergeable.
- **`cleanup-worktrees.sh` understands a locked worktree.** A worktree held by
  a live worker was reported `FAILED` and counted as a `leftover` — the wrap-up
  reads that as a leak, and the run that produced it summarized one live fixer
  as a leaked worktree. The script now parses the `locked` line: a lock naming
  a **running** pid is `KEPT` with the holder named and reported as `HELD`
  (a new `held=` count in the `OK` line, out of `leftover=`); a lock naming a
  **dead** pid is stale and is lifted, after which the ordinary dirty and
  remote-containment gates still decide; a lock placed by hand is never
  overridden. Pinned by three new cases in `tests/cleanup-worktrees.test.sh`.
- **A worker may not end its turn waiting on a background command.** The
  orchestrator cannot see a worker's background job, so a turn ending on
  "waiting for the test run to finish" is indistinguishable from a worker that
  died without reporting — in the field one fixer did it twice, with its fixes
  unpushed, costing two resume round trips and a stale head sha the
  orchestrator had to catch by hand. `code-author` and `diff-reviewer` now
  state the rule: checks run in the foreground, or are polled to completion in
  the same turn, before the `RESULT` line.
- **A ticket's blockers are no longer a triage size signal.** The dispatcher
  scored an issue `oversized` partly on its three `Blocked by` entries — all
  merged into `main` before the build, since the orchestrator only triages a
  sub-issue once its blockers are delivered. It scored the ticket for finished
  work, and inverted the rubric's own rule that a merged pattern makes a
  ticket *cheaper*: the issue came back CLEAN on its first review with zero fix
  cycles.
- **The post-merge sibling refresh covers every still-open member, one call
  per Bash invocation.** A wave member mid-fix-cycle is precisely the one that
  goes stale, and skipping it deferred a conflict to the merge gate forty
  minutes later with the conflict queue idle in between; an `update-branch`
  that fails on a conflict is now stated as what *enqueues* a PR. The
  refreshes must also be issued as separate commands — a `for` loop over the
  wave reads as a bulk code-host write to the permission classifier and was
  denied wholesale, while the same calls run singly went through untouched.
- **Merge conflicts no longer fan out into parallel rewrites.** Merge-fix
  workers resolve against `main` *as it is now*, so running three at once
  delivered one PR and queued two rewrites — a run in the field spent two opus
  workers to redo the same conflict, and O(N²) is the shape of that for N
  conflicting PRs. The first conflict of a wave now switches it to a
  **conflict queue**: at most one merge-fix worker alive in the whole run,
  spawned only for the PR at the head of the queue and only after the previous
  one is in `main`, with a plain merge retried first (the winner's merge often
  took the conflict with it). Builds and reviews of non-conflicting members
  carry on underneath — the queue serializes the merge path, not the wave.
- **Merge-fix rebases onto fresh `main` instead of merging `main` into the
  branch**, so the PR's diff stays the PR's own work and the reviewer is not
  handed the whole of `main` a second time. It falls back to a merge when the
  branch is the wrong shape for a rebase, and says which it did.
- **A stale base no longer escalates a healthy PR.** The orchestrator records
  `main`'s sha before spawning the merge-fix and re-checks it before merging.
  If `main` moved while the worker ran, the failure is stale-base, not a bad
  resolution: it costs an `update-branch` and a respawn, and does **not**
  consume the one-retry budget that used to escalate PRs with nothing wrong
  with them.

## [0.20.0] - 2026-08-12

### Added
- **Two `PreToolUse` guards that make `/developer` rules enforceable instead of
  hopeful.** `hooks/require-background-workers.sh` refuses a spawn of
  `code-author`, `diff-reviewer` or `dispatcher` with an explicit
  `run_in_background: false`, and tells the model to re-issue the identical
  call in the background. `hooks/no-ci-logs-in-orchestrator.sh` refuses
  `gh run view … --log*` from the primary checkout while a run is in flight —
  workers, which run in linked worktrees, are exactly who should read those
  logs and fall through untouched. Both stay silent unless every guard holds,
  and `tests/developer-hooks.test.sh` pins the silences as tightly as the
  denials.
- **`/developer` knows how to resume itself.** A new *Resuming the
  orchestrator* section states that while a run is in flight every prompt
  reaching the orchestrator is a resume — a bare "continue" included — and
  never a no-op. It rebuilds the run from the three things that outlive a dead
  context (the task board, the run log, `ListAgents`), then recovers each
  unfinished sub-issue in cost order: resume the live worker with
  **SendMessage**, else re-enter the per-sub-issue pipeline step 0, else start
  it from triage. Field runs lost a whole build and stalled for over an hour
  because none of this was written down.
- **Spawn rows in the run log.** BUILD, FIX and MERGE-FIX/HARVEST spawns now
  append an `event=spawned … agent=<agentId>` line to
  `.scratch/developer-run-<spec>.log`, so a sub-issue in flight leaves a trace
  a resume can read after a compaction. Terminal rows are the ones carrying
  `outcome=`, and the wrap-up now filters on that before handing rows to the
  harvest — spawn rows never reach the ledger.

### Fixed
- **`/developer` confirms a build's PR exists before reviewing it.** A field run
  had a `code-author` report `RESULT pr=<N>` for a number the host 404s on, with
  the entire implementation still uncommitted in its worktree — the publish step
  had never run. Nothing in the pipeline was checking, and only the reviewer's
  incidental failure caught it. The Build step now spends one `gh pr view` on
  every reported number, and on a 404 resumes the live worker with
  **SendMessage** instead of re-spawning the build: in the field that recovered
  the whole thing in ~29 minutes against ~49 to rebuild it.
- **The merged-branch delete no longer errors on hosts that delete it for you.**
  Many hosts remove the head branch on merge, and against one of those the
  cleanup step's bare `git push origin --delete` failed with `remote ref does
  not exist` on every single merge of a run — noise indistinguishable from a
  delete that failed for a reason worth knowing. It is now guarded by
  `git ls-remote --exit-code --heads`. The delete itself stays: `cleanup-
  worktrees.sh` only ever deletes *local* branches.
- **A red CI run gets one retry before `/developer` pays for a fix cycle.**
  `gh run rerun <run-id> --failed`, once per PR and never twice: an
  intermittent suite reds a change that is fine, and one CI run is far cheaper
  than a fixer plus a re-review, while a retry *loop* would merge a genuinely
  broken flaky test by persistence. A field run spent this exact case and only
  escaped it because the orchestrator improvised the retry.
- **The orchestrator may not read CI logs.** `gh run view --log-failed` and
  anything like it dumps raw job output into the context the whole design
  protects — six such calls compacted a field run's main context. The Merge
  step's `--json` classification is now stated as the whole diagnosis the
  orchestrator gets; past it, the answer is the retry and then the fixer, which
  already receives the failing job's URL.
- **The `/developer` wrap-up archives the run log instead of deleting it.** It
  now moves to `.scratch/archive/developer-run-<spec>-<timestamp>.log`, which
  stops the next run re-appending its rows just as well as `rm` did, without
  being destructive. Reaching the wrap-up is not proof the run is over — a
  human lifting an escalation restarts the loop, and a field run that did
  exactly that lost the rows of four sub-issues and had the second harvest
  rebuild them from recall. A resume also reads the archive when a wrap-up
  already ran this spec.
- **The `/developer` checks gate no longer reads "no checks yet" as red.**
  `gh pr checks` exits non-zero both when a check fails and when none is
  registered, and the gate's comment claimed only the first — so the seconds
  right after a `gh pr update-branch` (which moves the head sha) looked like a
  red with no run to classify. The gate now waits for CI to attach at least one
  check before watching them, and treats a branch that never gets one as
  infra-red. The skill also states that a command may never open with a bare
  `sleep` — the harness blocks it — and points at `until`/`for` loops or the
  Monitor tool instead.

### Changed
- **Every `/developer` worker spawn is `run_in_background: true`**, in both
  execution modes, dispatchers included. A foreground spawn holds the
  orchestrator's turn open for the worker's whole run, so a Ctrl-C or a dropped
  connection destroys the worker's context, worktree and commits; a background
  worker survives the same interruption and stays reachable. Sequential mode
  now means *wait for the result before spawning the next*, not *spawn in the
  foreground*.
- **The orchestrator keeps each running worker's `agentId`** (dropped as soon
  as its `RESULT` arrives) and gives every spawn a `description` naming the job
  and the sub-issue, so a live worker can be identified and resumed instead of
  rebuilt.

## [0.19.3] - 2026-07-24

### Fixed
- **`cleanup-worktrees.sh` can no longer destroy the only copy of any
  work.** Two structural guards replace trust in the caller: a worktree with
  uncommitted changes (staged, unstaged, or untracked) is never removed, and
  a local branch is deleted only when its tip is contained in a
  remote-tracking ref — so everything the script deletes is restorable with
  `git branch <name> <remote>/<name>`. Unpushed branches, dirty worktrees,
  and checked-out branches all come back as `KEPT` lines naming the reason,
  and the final `OK` line grows a `kept=<n>` count.

### Changed
- **`cleanup-worktrees.sh --sweep` matches worker worktrees by path only.**
  The sweep no longer applies the `agent/*` / `fix/pr-*` / `worktree-agent-*`
  name globs to worktrees elsewhere in the repo — a checkout of yours that
  happens to sit on a worker-named branch is out of its reach. Worktrees
  outside `.claude/worktrees/` are reached only by explicit `--branch`/`--sha`
  flags, which stay caller-scoped by design.
- `--max-branches` now counts only branches that already passed the
  remote-containment gate, so kept branches no longer eat into the cap.

### Added
- `tests/cleanup-worktrees.test.sh`: self-contained regression tests (bare
  origin + clone fixtures) pinning the cleanup script's guarantees. Run with
  `bash tests/cleanup-worktrees.test.sh`.

## [0.19.2] - 2026-07-24

### Fixed
- **`cleanup-worktrees.sh --sweep` no longer reaps worker branches from other
  runs.** The final-sweep branch deletion matched `agent/*`, `fix/pr-*` and
  `worktree-agent-*` against **every** ref in the repo, so a run launched
  without `--keep-branches` deleted every worker-named branch ever
  accumulated — not just its own — including old branches unrelated to the
  current spec. The sweep now deletes only the branches of the worktrees it
  removes in this pass; a worker-named branch with no worktree survives and
  must be targeted with an explicit, run-scoped `--branch` glob. Explicit
  `--branch` deletion is unchanged (still caller-scoped, repo-wide by design).

### Added
- **`--max-branches <n>` safety cap on `cleanup-worktrees.sh`.** Any single
  invocation that would delete more than `<n>` local branches (default 20; `0`
  disables) now deletes **none** of them: it prints a `WOULD-DELETE` line per
  candidate and an `ABORT` line, and exits 3. The worktrees are already
  removed (non-destructive — the branches still hold their commits), leaving
  the branch list for a human to confirm rather than executing a mass deletion.

## [0.19.1] - 2026-07-24

### Fixed
- **`cleanup-worktrees.sh` no longer aborts on an empty match list under old
  bash.** Three loops iterated `"${patterns[@]}"` / `"${shas[@]}"` without the
  empty-array guard the branch-freeing loop already used, so under `set -u` on
  bash < 4.4 (notably macOS's default `/bin/bash` 3.2) a run with no matching
  array — `--sha` only, or `--sweep` over a detached worktree with no `--sha` —
  raised `unbound variable` and exited. Guarded all three with the existing
  `${arr[@]+"${arr[@]}"}` idiom; behaviour on bash ≥ 4.4 is unchanged, where the
  bare expansion was already safe.

## [0.19.0] - 2026-07-21

The pipeline's cheapest worker stops authoring its only design decision:
an `oversized` ticket's split is now drafted where the original cut was
made, not approved off a low-effort triage line.

### Changed
- **An `oversized` split proposal is a seed, not a decision.** The
  dispatcher's `hints=` on an `oversized` verdict now name the issue's
  **fault lines** — where it splits — instead of posing as the finished
  partition, and the escalation comment and wrap-up route the actual cut to
  `/to-tickets` in a fresh session with a high-tier model and high effort,
  the conditions the original spec→tickets cut was made under. The
  dispatcher runs at pinned `effort: low` — right for classifying, and the
  `oversized` signals are checklist-shaped — but its hints were the
  pipeline's only design-shaped output, and the wrap-up used to invite a
  one-line "approve the proposed split?": an anchor on the cheapest
  worker's hardest task. The routing is advisory by construction (skills
  inherit the session's model and effort; only agents pin theirs) — a
  pinned-tier split worker is parked in the backlog until a run shows a bad
  partition actually being approved.

## [0.18.0] - 2026-07-21

Everything the spec #397 field run taught: the build ladder loses its cheap
rung, a red the CI never ran stops costing fix cycles, sibling PRs stay in
sync after every merge instead of failing behind it, the run's calibration
lessons reach the ledger, and the builder's reasoning effort stops drifting
with the operator's session settings.

### Changed
- **Builder effort pinned to `medium`, and recorded per ledger row.**
  `code-author` was the only worker without an `effort:` in its definition
  (dispatcher pins `low`, diff-reviewer `high`), so builds ran at whatever
  the operator's saved session default happened to be — a personal setting
  the pipeline neither chose nor recorded, changing silently between runs.
  `medium` is the value every ledgered run actually built with, so the pin
  changes nothing today; it stops the variable drifting tomorrow. The run
  log row gains `effort=` next to `model=` so each row is self-contained
  when comparing runs (older rows without the field parse as before).
- **A red the CI never ran is no longer a fix cycle.** All three CI readers
  now classify a red before spending on it, via the code-host docs' new
  classify-a-red operation (on GitHub: a failed job with zero executed
  steps, or a `startup_failure` run, never exercised the code): the merge
  gate escalates and ends the run instead of dispatching a fixer — an
  un-startable CI reds every later PR identically — the reviewer treats it
  as "no checks recorded" and falls back to its local run, and a CI-only
  fix job reports `blocked reason=ci-infra` instead of waiting for a green
  that cannot come. Field evidence (spec #397): a repo out of Actions
  minutes cost a full fix cycle — a worker polling a job with zero steps —
  plus an escalation, for a red that said nothing about the code. The
  GitLab template maps the same split via `failure_reason`; a code-host doc
  without the operation keeps the old behaviour (every red is code-red). `trivial` now builds with sonnet
  and the fix-cycle escalation is sonnet → opus. Field evidence (spec #308,
  plus the ledger's earlier haiku rows): on comparable tickets haiku builds
  cost as much or more than sonnet in tokens and wall-clock, missed domain
  vocabulary sitting two lines above their edit, and were the run's only
  workers to escape their worktrees and operate on the primary checkout —
  the cheap tier wasn't cheap.
- **Parallel staleness fixed at the source.** After every serial merge the
  orchestrator refreshes the wave's still-open sibling PRs per the code
  host's update-branch operation (`gh pr update-branch` on GitHub), and the
  checks gate re-syncs a red PR that is merely `BEHIND` main — once per PR —
  before spending a fix cycle. Spec #308 lost three 10–15-minute fix cycles
  to branches cut from a `main` that predated a sibling's merge; each was
  one API call's worth of work.
- **Scoring lessons now reach the ledger.** The dispatcher's rubric scores
  pattern existence at triage time explicitly — first-of-family up a tier,
  copy-of-a-merged-pattern down one — and the wrap-up hands the harvest the
  orchestrator's own calibration notes (the *mechanism* behind a mispriced
  tier), so run lessons land in the ledger's `## Local calibration` instead
  of dying in the chat summary.

### Fixed
- **Sweep warns on a hijacked primary checkout.** `cleanup-worktrees.sh` now
  prints a `WARN` when the primary checkout sits on a worker branch
  (`agent/*`, `fix/pr-*`, `worktree-agent-*`), not only when it is in
  detached HEAD — the on-a-branch escape produced only an easily missed
  `KEPT` line before. The sweep also deletes stray `worktree-agent-*`
  branches whose worktree is already gone.

## [0.17.0] - 2026-07-19

Context economy: the orchestrator stops paying for material it will not use,
the builders stop re-reading the whole spec once per sub-issue, and a ticket
that cannot fit in one session is now caught before a builder burns three fix
cycles on it. Plus the lessons of the first field run: the pipeline no longer
leaks worktrees, and a run that escalates ends with the questions that
unblock it.

### Added
- **`oversized` triage verdict** (report C4). The dispatcher's rubric gains a
  fourth verdict for issues that do not fit in a single fresh context window —
  3+ modules with no pattern to imitate, several vertical slices behind one
  title, a migration paired with a feature. The orchestrator does not build
  them: it escalates straight to a human, spending no build, review or fix
  cycle, and the escalation comment carries the **proposed split** the
  dispatcher already worked out (its `hints=` field changes job for this
  verdict). Until now the strongest signal triage could send was
  `complex → opus`, and a stronger model does not make an oversized ticket
  fit — it just fails more expensively. A malformed `RESULT` still falls back
  to `opus` **and builds**: an unparseable line is not an `oversized` verdict.
- **CI gate before merge** (report D3). With `merge: auto`, the Merge step now
  waits for the change's checks (`gh pr checks --watch --fail-fast`) and
  refuses to merge on red. Red checks are routed to a **fix cycle** with the
  failing job's URL, not to the merge-fix job: previously every merge failure
  was read as a conflict, so a repo with required checks answered a red build
  by dispatching an opus worker to resolve conflicts that did not exist, then
  escalated with the wrong diagnosis. A repo with no branch protection could
  merge its own red build outright. The `code-host-*.md` templates gained a
  `CI` declaration and the operations to read it, and
  `/setup-developer-skills` now asks for it; `CI: none` reproduces the old
  behaviour exactly.
  - `approve-merge.sh` enforces the same gate deterministically: the hook now
    checks the change's `statusCheckRollup` and approves only on green.
    Otherwise it stays silent — it never emits a `deny` — so a red or pending
    build falls back to the normal permission flow instead of being waved past
    the auto-mode classifier. A repo with **no** checks at all is still
    approved, unchanged; an unreachable or unauthenticated `gh` counts as
    unknown, and unknown is not green.
  - `fix-pr` accepts a **CI-only** job: failing checks count as feedback, so a
    change whose build broke after a CLEAN review no longer hits the skill's
    "nothing to act on" refusal — which would have escalated every red build
    the new gate caught, the exact opposite of the gate's purpose. Such a job
    has no threads to reply to; it records what it fixed as a comment on the
    change instead.
- **`## Spec extract` in every ticket** (report C3). The three delivery-ops
  templates now require whatever splits a spec — `/to-tickets` — to copy the
  parent's applicable Implementation and Testing Decisions verbatim into each
  child. A ticket carrying that section is self-sufficient, and the default
  inverts: `implement-issue`, the code-author BUILD job and the dispatcher
  read the ticket, falling back to the full parent spec only when the section
  is missing. A ten-child spec used to have its whole body read ten times,
  competing with the code exploration a builder cannot cut.

### Changed
- **The reviewer trusts green CI** (report C8). `review-pr` now reads the
  checks recorded for the change's head sha before doing anything expensive:
  green means no dependency install and no local suite — the diff and spec
  fidelity are the review; red is an automatic NEEDS_FIXES quoting the failing
  job's URL, with no attempt to reproduce it. Running the suite was the most
  expensive part of every review, in the most expensive model, and on a repo
  with CI it was the third run of the same commands on the same commit. Repos
  that declare no CI keep running it locally, unchanged.
- **`/developer` loads its conditional material on demand** (report C2). The
  orchestrator skill was one 814-line block mixing the common path with
  material most runs never reach; it now keeps the common path and reads three
  siblings when the step needs them: `LOCAL-HOST.md` (every local-host and
  local-tracker adjustment, read at the start only when a contract doc says
  the host or tracker is local), `MERGE-FIX.md` (the merge-fix job, read at the
  first conflict) and `WRAP-UP.md` (the seven closing steps including the
  harvest prompt, read once when the loop ends). A GitHub run on a spec that
  merges cleanly no longer pays for any of it.
- **A wrap-up with escalations ends with the questions that unblock them** —
  one per escalated sub-issue, phrased so a one-line reply resolves it. The
  first field run described its two escalations accurately and the human
  still had to ask "what do you need from me?" — the orchestrator knew the
  answer all along.

### Fixed
- **Worker worktrees no longer leak past the run.** The first field run left
  eleven behind, in three shapes the cleanup could not name: reviewer
  worktrees detached at a sha a later fix cycle superseded (the per-sub-issue
  pass names only the final head sha), a merge-fix worker improvising
  `mergefix/pr-N` because `fix/pr-N` was still held by the first fix cycle's
  live worktree, and a final sweep blind to both. `cleanup-worktrees.sh
  --sweep` now also matches by **path** — every worker worktree under
  `.claude/worktrees/`, branch or detached — and deletes the branches those
  removals free.
- **Colliding fix branches get canonical fallback names.** A second fix cycle
  uses `fix/pr-N-r2` (`-r3`, …) and the merge-fix job `fix/pr-N-merge` when
  `fix/pr-N` is taken; the per-sub-issue cleanup matches `fix/pr-N*`, so a
  collision no longer produces a name nothing matches.
- **The sweep reports what it could not remove instead of an unconditional
  `OK`.** It re-checks the filesystem after the prune — a failed removal can
  leave a directory git has already forgotten — prints a `LEFTOVER` line per
  survivor, and the final line carries a `leftover=` count. The wrap-up
  claims a clean sweep only on `leftover=0`; the first field run summarized
  "all worktrees swept" over eleven survivors because the script's `OK` only
  ever meant "everything I matched".

## [0.16.0] - 2026-07-19

Run robustness: a `/developer` run can now be interrupted and re-launched
without paying for the work it already did, and it stops paying twice for the
work it will never finish. **Breaking**: the plugin is now the only install
route — see *Removed*.

### Added
- **Resume instead of rebuild** (report D1). The delivery pipeline gains a
  step 0: before triaging a sub-issue it asks the code host whether an open
  change already references it (`gh pr list --search '"Closes #<N>" in:body'`),
  and enters at the right stage — Review when the PR has no unresolved threads,
  the Fix cycle when it has, Triage/Build only when there is no PR at all. A
  session that died mid-run used to re-enumerate the same open sub-issues and
  rebuild them from scratch, opening a second PR per sub-issue and paying for a
  second review of it. Two open changes for one sub-issue escalate rather than
  guess. The `code-host-{gitlab,local}.md` templates map the two new operations
  (find the open change for an issue; count its unresolved threads) for the
  other hosts.
- **The `ready-for-human` label is now a gate, not just a marker** (report D2).
  The pick (spec loop step 1 and the parallel wave) skips any sub-issue
  carrying the escalation label — previously it was applied on escalation and
  never read again, so "skip what you escalated" lived only in the session's
  memory and the *next* run happily picked the same sub-issue up and burned
  three more fix cycles against the same wall. The contract is symmetric and
  documented in the wrap-up: **removing the label re-queues the sub-issue**,
  and the re-run resumes its PR (D1) instead of rebuilding it. The GitHub
  sub-issue enumeration now fetches labels for this.
- **Ledger rows are written when they happen** (report C6). Each sub-issue
  appends its row to `.scratch/developer-run-<spec>.log` the moment it goes
  terminal (new pipeline step 7); the wrap-up reads that file instead of
  recalling ten sub-issues' worth of tiers, PR numbers and cycle counts through
  a context compaction. The harvest gets the rows verbatim, and the log is
  deleted once they are committed to the ledger.

### Changed
- **A worker's entire final message is its `RESULT` line** (report C1). The old
  contract ("end your reply with exactly one line, nothing after it") only
  pinned the *last* line, so a thorough builder prefaced it with a summary that
  landed whole in the orchestrator's context — 30–50 such reports in a ten
  sub-issue run, none of which survive the run. All three agents and every
  spawn prompt now require the line to be the whole message, and point the
  worker at the durable homes for anything worth keeping: the PR body,
  `## Discoveries`, thread replies.
- **Workers run targeted, quiet checks** (report C5). `implement-issue` now
  prescribes the discipline `/implement` already had: during TDD run **only the
  affected test file**, with the project's quietest reporter, and the full suite
  **once**, at the end — on red, re-run just the failing file. `fix-pr` and
  `review-pr` ask for quiet reporters and targeted re-runs too, and the
  worktree bootstrap installs silently (`pnpm install --reporter=silent`) in
  both `implement-issue` and `code-author`. The context eaters inside a worker
  were never the source files: they were install logs and the same green suite
  printed five times.
- **Blockers are parsed by section** (report D5). `grep -A3 -i "blocked by"`
  read a fixed window by construction — dropping the fourth blocker of a longer
  list and capturing the head of the next section on a shorter one. Replaced
  with section extraction (`awk '/^##[#]* *[Bb]locked by/{f=1;next} /^#/{f=0} f'`)
  in `/developer` and `delivery-ops-github.md`. The sub-issue GraphQL queries
  (`first: 50`, unchecked — `first: 20` in `implement-issue`) now fetch
  `pageInfo { hasNextPage }` and **stop the run when it is true**: a spec with
  more children than one page was silently delivered as complete, and a spec
  that genuinely has 50+ sub-issues is not sized for this pipeline — it gets
  reported for splitting, not paginated through.

### Removed
- **The `npx skills add sgomez/developer-skills` install route is gone**
  — **breaking**. The plugin (`/plugin install developer-skills@sgomez`) is now
  the only supported way to install. That route copied skill folders but could
  not install agents, so it delivered a `/developer` that could not run until
  `/setup-developer-skills` hand-copied `dispatcher`, `code-author` and
  `diff-reviewer` into `.claude/agents/` — agents that then sat outside
  `/plugin update` and drifted from the release. It bought no portability
  either: the pipeline depends on Claude-Code-only primitives (per-spawn model
  tiers, `effort:`, worktree isolation), so it served the same audience as the
  plugin route, worse.

  **If you installed that way**: install the plugin, restart the session, and
  delete the three stale files from your repo's `.claude/agents/` — an
  un-namespaced `code-author.md` there shadows nothing, but it will rot.
  `/setup-developer-skills` now refuses to proceed when the plugin is not
  loaded, and everything it wrote to `docs/agents/` stays valid.

### Fixed
- **The merge hook only approves from the primary checkout** (report D6).
  `approve-merge.sh` keyed on a `merge: auto` line in
  `docs/agents/developer-defaults.md` under the caller's `cwd` — a committed
  file, so it is equally present in every worker's worktree, and a worker that
  ran `gh pr merge` on its own would have been auto-approved. It now also
  requires `git-dir == git-common-dir`, true only in the primary checkout where
  the orchestrator runs. Merging was already the orchestrator's alone; now the
  hook enforces it deterministically instead of trusting the prose.
- **The linked-worktree check no longer misreads the primary checkout as a
  worktree.** Every worker guards its checkout by comparing `git rev-parse
  --git-dir` against `--git-common-dir`, which git prints in whichever form is
  shortest from the current directory: identical at the repository root, but
  `/abs/path/.git` versus `../.git` from any subdirectory of it. The guard read
  that difference as "I am safely inside a worktree" and let the checkout run,
  detaching the user's HEAD — the exact accident the guard existed to prevent,
  and the source of the `WARN primary checkout … is in detached HEAD` line the
  cleanup script reports. All four call sites (`review-pr`, `fix-pr`,
  `implement-issue` and `approve-merge.sh`) now pass `--path-format=absolute`,
  so the two paths are comparable — and the `diff-reviewer` agent stopped
  being a fifth, since it now states the rule the checkout must satisfy and
  leaves the command to the skill it already tells the worker to follow. In the hook
  the same defect ran the other way and silently withheld approval: it also
  now resolves `docs/agents/developer-defaults.md` from the repository root
  rather than from `cwd`, so a `merge: auto` run started from a subdirectory is
  approved as intended.

## [0.15.0] - 2026-07-16

`merge: auto` finally delivers unattended under Claude Code's **auto mode**.
The classifier had been denying the orchestrator's merge as an unreviewed
one — correctly, on the facts: under this pipeline's design nobody ever
approves the PR. An allow-list rule never exempted it (observed with
`Bash(gh pr merge:*)` in place for days while merges were still denied); a
PreToolUse `allow` does, because it resolves before the classifier runs.

### Added
- **PreToolUse hook that auto-approves the pipeline's one sanctioned merge.**
  A new plugin hook (`hooks/approve-merge.sh`, registered by `hooks/hooks.json`,
  which Claude Code auto-loads from the standard path — the manifest must not
  name it too) grants a PreToolUse `allow` decision to exactly
  `gh pr merge <PR> --merge|--squash|--rebase`, and only in repos whose
  `docs/agents/developer-defaults.md` carries `merge: auto`. This is the
  deterministic path the allow-list alone could not provide: in auto mode the
  classifier re-evaluates the orchestrator's unattended merge as a
  "merge without human approval" pattern and denies it *even with*
  `Bash(gh pr merge:*)` allow-listed — observed with the rule in place for
  days before a merge was still denied. Everything else defers untouched:
  chained commands, `--admin`, any non-merge Bash, and `merge: manual` repos
  never get the `allow`, so nothing is widened beyond that single command.

### Fixed
- **A review worker can no longer detach the primary checkout.** The
  `review-pr` checkout step was a two-part advisory — "confirm you are in a
  linked worktree, *then* check out the change head detached" — that a worker
  could skip, running `git checkout --detach FETCH_HEAD` in the primary
  checkout and leaving it in detached HEAD at the PR head. The worktree check
  is now folded into the checkout command itself
  (`[ "$(git rev-parse --git-dir)" != "$(git rev-parse --git-common-dir)" ] || exit 1`),
  so a drifted cwd yields a clean `blocked` report instead of hijacking the
  user's working state. Mirrored in both `diff-reviewer` agent copies.

## [0.14.0] - 2026-07-11

The review gate sheds every trace of approval authority, unblocking the
pipeline under Claude Code's **auto mode**: its classifier denied the old
reviewer spawn as Self-Approval — a sub-agent with delegated review-posting
*and* mark-ready authority over a PR authored by a sibling sub-agent of the
same session.

### Changed
- **Marking the PR ready moves from the reviewer to the orchestrator.**
  The `diff-reviewer` still posts the review itself — always a single
  COMMENT submission, never an approval event and never `gh pr ready` —
  and the `/developer` orchestrator runs the code-host doc's mark-ready
  operation after the verdict. Local hosts unchanged: `Status: ready`
  travels in the reviewer's change-file commit. The reviewer spawn prompt
  drops the self-attested authorization wording ("you are authorized to
  perform these code-host writes") that the classifier read as delegated
  self-approval.
- `/developer`'s permission-denial rule now also covers the orchestrator's
  own code-host writes (marking ready, merging): a denied action is never
  re-run or re-shaped into a different command — the sub-issue escalates.

### Fixed
- `/setup-developer-skills` no longer writes any `autoMode` block. The old
  one was doubly wrong: it went into the shared `.claude/settings.json` — a
  scope the auto-mode classifier deliberately ignores (a checked-in repo
  must not grant itself trust), so it was dead config — and it is
  unnecessary anyway, because explicit `permissions.allow` rules resolve
  *before* the classifier and narrow rules carry over into auto mode, so
  the pipeline's allowlisted writes are never classified. The `gh`/`glab`
  rules stay in the shared file; the machine-specific cleanup-worktrees.sh
  rule goes to `.claude/settings.local.json`.

## [0.13.0] - 2026-07-10

The `/developer` pipeline learns across runs and finishes what it starts: the
dispatcher calibrates its triage from a per-repo delivery ledger, forwards
its exploration as build hints, and the wrap-up closes the spec/PRD itself
once every sub-issue is delivered.

### Added
- **Spec auto-close**. The `/developer` wrap-up now closes the spec/PRD issue
  itself when every sub-issue is verified CLOSED against the tracker (with a
  comment naming the delivery), instead of leaving it open forever. With
  `merge: manual` the spec stays open and the human merge queue gains an
  explicit final step — close the spec after the last sub-issue; the
  two-argument mode (`/developer <spec> <subissue>`) runs the same check
  when the delivered sub-issue was the spec's last open one.
- **Delivery ledger + dispatcher calibration** (report F1). The wrap-up harvest
  job now also records the run in `docs/agents/delivery-ledger.md` — one
  `## Run log` row per delivered sub-issue (date, model, PR, verdict, fix
  cycles, wave, outcome) — and distills a `## Local
  calibration` section from the accumulated log when a class of issue proves
  consistently mis-tiered. The `dispatcher` reads that calibration on top of
  its generic rubric, so triage learns this repo's real complexity across
  runs.
- **Dispatcher triage brief** (report FF1). `dispatcher`'s `RESULT` line now
  also carries `touches=` (dirs/modules the issue will touch) and `hints=`
  (the pattern or file to imitate) — the exploration it already does to
  score complexity, previously thrown away. The orchestrator forwards
  `hints` verbatim into the Build step's prompt, so the builder starts from
  what triage already found instead of re-exploring the same ground cold.

## [0.12.0] - 2026-07-09

Second round of alignment with mattpocock/skills v1.1 (see 0.11.0): the
review gate adopts the Spec axis and the Fowler smell baseline from Matt's
new `/code-review`, and TDD matches the v1.1 loop (refactor deferred to
review).

### Added
- `review-pr` now reads the **originating spec** (the issue behind the PR's
  `Closes #N`, plus its parent spec/PRD) and checks **spec fidelity**:
  requirements missing, partial, or implemented wrong, and scope creep are
  actionable findings. Previously the CLEAN gate never fetched the issue, so
  a PR implementing the wrong thing could pass.
- `review-pr` carries Fowler's refactoring-smell catalogue (mysterious name,
  feature envy, data clumps, …) as **non-blocking notes** — judgement calls
  that never flip the verdict.
- `diff-reviewer` verdict semantics updated to match: spec violations are
  NEEDS_FIXES; refactoring smells are notes under CLEAN.

- `delivery-ops-gitlab.md`: "Discover a sub-issue's blockers" operation for
  parity with GitHub — body sections stay canonical; native blocking links
  (GitLab Premium) are cross-checked when present.

### Changed
- `implement-issue` TDD loop aligned with mattpocock/skills v1.1: red →
  green only; refactor-level cleanups are deferred to the review phase
  (the diff-reviewer flags them).
- `implement-issue` now explicitly follows the parent spec's Implementation
  Decisions and Testing Decisions (pre-agreed seams, prior-art tests) —
  `/to-spec` agrees those with the user precisely so the implementing agent
  honours them.
- **Terminology: "PRD" → "spec"** across the whole surface (skill
  descriptions, orchestrator prose and prompts, agent definitions, README,
  plugin manifest), matching `/to-spec`'s vocabulary. Placeholders renamed
  too (`<prd>` → `<spec>`, `<PRD_NUMBER>` → `<SPEC_NUMBER>` — the
  orchestrator↔worker prompts changed in lockstep). "PRD" remains only where
  it aids recognition, mirroring Matt's own usage: first-contact alias in the
  README and the `/developer` trigger, "spec/PRD" where a skill must locate
  documents older repos still name PRD (review-pr's originating spec, the
  delivery-ops parent markers), and the local tracker's `PRD.md` filename,
  which Matt's local seed still writes.

### Fixed

Findings from the first real local-host run (local tracker + local code
host, three sub-issues):

- `/developer`: on a local code host the review of a fresh change
  dead-ended on git's "branch already used by worktree" — the build
  worker's worktree outlives it and holds the change branch. The
  after-every-worker cleanup is now a structural part of the delivery
  pipeline (not a prose aside), and the orchestrator recovers from a
  branch-held blocked report with a one-shot Cleanup + re-spawn instead of
  escalating.
- `/developer` wrap-up: the final `--sweep` can be denied by the auto-mode
  permission classifier (pattern-matched worktree removal). The wrap-up now
  falls back to targeted `--branch` passes after checking
  `git worktree list`, and README + setup offer an `autoMode.allow`
  sentence for `cleanup-worktrees.sh` — needed on every host, including
  local.
- `merge: manual` runs left the user asking "and now what?": the
  orchestrator now states the exact merge commands (per the code-host doc)
  the moment a sub-issue becomes ready-to-merge and again in the wrap-up
  merge queue, including the close-issue step where the host has no
  auto-close.
- Merge conflicts are never resolved in the main context (new rule): the
  merge-fix job now also serves `merge: manual` — the human aborts the
  half-merge and the orchestrator dispatches a worker to make the branch
  mergeable in its own worktree.

### Documentation
- README: division-of-labour paragraph — Matt's skills plan (grilling →
  spec → tickets) and offer the HITL endpoint (`/implement` +
  `/code-review`); `/developer` is its AFK counterpart, building, reviewing
  and validating each ticket with isolated clean-context agents.

## [0.11.0] - 2026-07-08

Integration with [mattpocock/skills v1.1](https://www.aihero.dev/skills/skills-changelog-v1-1-wayfinder-to-spec-to-tickets-grilling-improvements),
which renamed `/to-prd` → `/to-spec` and merged `/to-plan` + `/to-issues` →
`/to-tickets`, and prefers the tracker's native blocking links over
`Blocked by` body sections.

### Added
- `/developer` and `implement-issue` now check GitHub's **native issue
  dependencies** (`issue_dependencies_summary.blocked_by`) in addition to the
  `Blocked by` body section when picking the next unblocked sub-issue —
  `/to-tickets` wires native edges where the tracker has them, so body-only
  parsing could silently see everything as unblocked.
- `delivery-ops-github.md`: new "Discover a sub-issue's blockers" operation
  covering both native dependencies and the body fallback; body sections
  remain required as the portable fallback.
- `delivery-ops-local.md`: explicit rule that tickets are per-issue files
  under `.scratch/<feature>/issues/` — overriding `/to-tickets`' local-files
  default of a single root `tickets.md`, which the pipeline cannot see.

### Changed
- All references to `/to-prd` and `/to-issues` updated to `/to-spec` and
  `/to-tickets` (setup skill flow, delivery-ops templates).

### Documentation
- README: install command and dependency table updated to the v1.1 skill
  names, plus a `wayfinder` row and its place in the intended loop
  (`/wayfinder` → `/to-spec` → `/to-tickets` → `/developer`).

## [0.10.0] - 2026-07-08

### Added
- Tracker- and host-agnostic delivery pipeline: issues and changes live wherever
  `docs/agents/issue-tracker.md` and the new `docs/agents/code-host.md` say.
  GitHub (`gh`), GitLab (`glab`), and local (markdown issues under `.scratch/`,
  changes as local branches with a committed change file) are first-class;
  anything else configures as freeform prose. The skills keep their `gh`
  commands inline as the factory default and defer to the contract docs.
- Code-host templates (`code-host-{github,gitlab,local}.md`) and issue-tracker
  `Delivery operations` templates (`delivery-ops-{github,gitlab,local}.md`)
  bundled with `setup-developer-skills`.
- `--keep-branches` flag in `cleanup-worktrees.sh` for local code hosts, where
  the branch is the only copy of unmerged work.

### Changed
- `setup-developer-skills` no longer rejects non-GitHub repos: it configures
  the issue tracker and the code host as independent axes, skips the code-host
  question when no git remote exists (local is inferred), and forces
  `merge: manual` on local hosts (unattended merges never move a checked-out
  `main`).
- `setup-developer-skills` no longer tries to invoke `setup-matt-pocock-skills`
  (which declares `disable-model-invocation`): it refuses to start until
  Matt's setup has run, and tells the user the order.
- The `/developer` orchestrator reads the two contract docs at run start,
  closes delivered issues explicitly when the code host has no auto-close, and
  adapts Step 0 publishing, cleanup, and the docs harvest to local hosts.
- `issue-tracker-subissues.md` was absorbed into `delivery-ops-github.md`.

### Documentation
- README: setup order (`/setup-matt-pocock-skills` first, enforced), the two
  configuration axes, per-host permission blocks, and updated requirements
  (GitLab and local are now supported).

## [0.9.0] - 2026-07-06

### Added
- Configurable run defaults and a manual-merge mode for the developer pipeline.

## [0.8.0] - 2026-07-06

### Added
- Deterministic worktree cleanup script.

### Changed
- Deduplicated prompt content across the worker flows.

## [0.7.0] - 2026-07-06

### Added
- Discoveries capture during runs and a wrap-up docs harvest step.

## [0.6.0] - 2026-07-06

### Added
- Worktree bootstrap discipline.

### Changed
- Quieter merge flow.

## [0.5.0] - 2026-07-05

### Added
- `tasks` list and report commands.
- Worktree cleanup support.

## [0.4.0] - 2026-07-05

### Added
- Optional `--parallel` wave mode for the developer orchestrator.

### Documentation
- Documented required permissions and the Matt Pocock skills.

## [0.3.0] - 2026-07-04

### Documentation
- Documented Antigravity CLI install via native Claude plugin import.

## [0.2.0] - 2026-07-03

### Changed
- Renamed the `architect` agent to `dispatcher`.

### Fixed
- Hardened worker flows against first-run failure modes.

### Added
- Added project license.

## [0.1.0] - 2026-07-03

### Added
- Initial release: unattended PRD delivery pipeline for Claude Code.

### Fixed
- Plugin `agents` manifest field requires explicit `.md` file paths.
- Moved agents to the canonical top-level `agents/` directory.

[Unreleased]: https://github.com/sgomez/developer-skills/compare/v0.30.0...next
[0.30.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.30.0
[0.29.1]: https://github.com/sgomez/developer-skills/releases/tag/v0.29.1
[0.29.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.29.0
[0.28.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.28.0
[0.27.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.27.0
[0.26.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.26.0
[0.25.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.25.0
[0.24.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.24.0
[0.23.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.23.0
[0.22.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.22.0
[0.21.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.21.0
[0.20.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.20.0
[0.19.3]: https://github.com/sgomez/developer-skills/releases/tag/v0.19.3
[0.19.2]: https://github.com/sgomez/developer-skills/releases/tag/v0.19.2
[0.19.1]: https://github.com/sgomez/developer-skills/releases/tag/v0.19.1
[0.19.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.19.0
[0.18.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.18.0
[0.17.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.17.0
[0.16.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.16.0
[0.15.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.15.0
[0.14.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.14.0
[0.13.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.13.0
[0.12.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.12.0
[0.11.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.11.0
[0.10.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.10.0
[0.9.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.9.0
[0.8.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.8.0
[0.7.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.7.0
[0.6.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.6.0
[0.5.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.5.0
[0.4.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.4.0
[0.3.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.3.0
[0.2.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.2.0
[0.1.0]: https://github.com/sgomez/developer-skills/releases/tag/v0.1.0
