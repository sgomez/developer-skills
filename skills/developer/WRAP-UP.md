# Report

Read this file when the workflow's completion notification arrives. The
workflow already did the wrap-up work — final sweep, closing the spec —
and its result object holds everything below:
`subIssues` (number, title, blockers, outcome, reason, pr, model, cycles,
mergefix, wave, notes, left), `specPr` on a spec delivered on its integration
branch (pr, branch, outcome, reason, cycles, mergefix, notes, left), `forHuman`
(sub-issues held by the escalation label, each with the sub-issues it
holds), `split` (total, numbers) when this run cut the spec itself, `wrapUp` (the
sweep's lines and whether the spec closed), or `error` when the plan or the
split stopped the run: nothing was built then. Notify
`Spec #<spec> not started: <reason>`, give the error whole and stop here.

On the integration branch a sub-issue's `integrated` outcome means its PR
merged into `agent/developer/spec-<N>`, not into `main`; the sub-issue is
closed then, with a comment saying so, and its code reaches `main` with the
spec PR. Sub-issues integrated by earlier runs are closed and not listed. `specPr.outcome` is what reached `main`: `merged`,
`ready-to-merge` (reviewed, and its CI green where there is one), `escalated`, or `draft` (sub-issues still undelivered, so
neither reviewed nor merged).

With a **local** tracker or code host, `LOCAL-HOST.md` gives the merge
commands for the summary.

## 1. Push notification

Via the PushNotification tool:
`Spec #<spec>: <N> merged, <M> escalated, <K> still blocked.` — with
`merge: manual`, use
`Spec #<spec>: <N> ready to merge, <M> escalated, <K> still blocked.`
If the spec was closed, use
`Spec #<spec> completed and closed: <N> sub-issues merged.`
On the integration branch, count sub-issues as `integrated` and say what
happened to the spec PR: `Spec #<spec>: <N> integrated, spec PR #<pr>
<merged | ready to merge | escalated | left as draft>.`

## 2. Chat summary

With `split`, start with one line: nobody approved the cut, so say how many
sub-issues this run created.

One table: sub-issue, model, PR, fix cycles, merge-fixes, wave (parallel
mode), outcome. With a `specPr`, a last row for it: the spec PR, its fix
cycles (the whole-spec review's), merge-fixes, outcome. When `mergefix` is non-zero on much of the run, say so in a
line under the table — the sub-issues were rewriting the same files, and that
is the run's own evidence for delivering the next spec of that shape
sequentially.

Carry `notes` (cleanup `KEPT`/`WARN` lines) and `wrapUp` verbatim where they
report anything but a clean sweep: `LEFTOVER`, `KEPT`, `WARN`, `ABORT`
lines, or a denied sweep. `held=<n>` is a worker still alive, not a leak.
Never repair the primary checkout yourself.

List escalated sub-issues with reasons, and say how to put one back in play:
**remove its escalation label and re-run `/developer <spec>`** — the re-run
resumes whatever change it already has instead of building a second one.
Sub-issues the run never started (`blocked`) are listed with their blocker.

With any `left` (on a sub-issue or `specPr`), a **Found and not fixed** list:
every item, with its PR, none dropped or summarised away. These are the
review's findings no fixer did. Put first the ones that lose data, break
behaviour or affect security, and ask which should become issues; create only
those the user picks.

With `forHuman`, a **Waiting on you** list: each sub-issue, and what it holds.
Say how its work lands: a PR into `agent/developer/spec-<N>` that says
`Closes #<n>`, merged by the human — the next run counts it integrated and
closes it — or, for work that is not code (a manual check, a repo setting),
closing the issue by hand. Then **re-run `/developer <spec>`**: what it held
starts there, not in this run.

When anything escalated, **end the summary with the decisions themselves**:
one direct question per escalated sub-issue, phrased so a one-line reply
unblocks it — "close #363 as a duplicate of #349, or narrow it to a remaining
gap?", "re-cut #368 with /to-tickets — three fix cycles never converged?".

With `merge: manual` and a `specPr` ready to merge, the human's queue is that
one PR: give its merge command, and say the spec and its sub-issues close
with it. Without one, list the ready-to-merge changes **in dependency order**
(from `blockers`) — that is the human's merge queue — and give the **exact
commands** per the code-host doc's merge operation. End the queue with
closing the spec once its last sub-issue is closed (`gh issue close <spec>`
on GitHub). Sibling changes branched from the same `main` may conflict on
merge — point at the escape hatch: abort the half-merge and ask you for the
merge-fix job (SKILL.md, step 3).

## 3. Execution report

In parallel mode, one line per wave (dependency depth) listing its
sub-issues and outcomes, e.g. `Wave 2: #12 ∥ #14 ∥ #15 — 2 merged, 1
escalated, 1 merge-fix on #14`. A sub-issue starts as soon as its own
blockers merge, so waves overlap; they describe the dependency shape, not
time slots. In sequential mode, the delivery order with any merge-fixes.
