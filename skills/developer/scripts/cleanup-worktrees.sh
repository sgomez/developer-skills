#!/usr/bin/env bash
# cleanup-worktrees.sh — remove linked worktrees and local branches left
# behind by /developer worker jobs.
#
# Deterministic by design: the orchestrator calls this script instead of
# improvising `git worktree remove` / `git branch -D` from prose. And
# loss-proof by construction: it refuses to destroy the only copy of
# anything — a worktree with uncommitted changes is kept, and a branch is
# deleted only when its tip is contained in a remote-tracking ref, so every
# branch it deletes is restorable with `git branch <name> <remote>/<name>`.
#
# Usage:
#   cleanup-worktrees.sh --branch <glob> [--branch <glob>]... [--sha <sha>]... [--keep-branches] [--max-branches <n>]
#   cleanup-worktrees.sh --sweep [--branch <glob>]... [--sha <sha>]... [--keep-branches] [--max-branches <n>]
#
#   --branch  remove linked worktrees whose checked-out branch matches the
#             glob, and delete matching local branches (repeatable). An
#             explicit --branch glob is caller-scoped, so it targets matching
#             branches repo-wide, worktree or not — pass names narrowed to the
#             run (e.g. agent/developer/issue-<subissue>), never a bare agent/*.
#   --sha     remove linked worktrees detached at this commit — the
#             diff-reviewer case (repeatable, full SHA)
#   --sweep   the final wrap-up pass: removes every linked worker worktree
#             under the primary checkout's .claude/worktrees/ — branch or
#             detached. A worker's directory is named wf_* (a workflow agent)
#             or agent-* (an Agent tool worker); any other name there is a
#             human's `claude --worktree` session and is never touched or
#             reported. The sweep assumes no other agent session is live on
#             this repo. It matches by path ONLY: a worktree elsewhere is reached only by an
#             explicit --branch/--sha, and a branch that had no worktree in
#             this pass is never deleted (those belong to other runs).
#   --keep-branches
#             remove only the worktrees; never delete local branches. For
#             local code hosts, where the branch is the only copy of the work
#             (with no remote-tracking refs the containment gate below keeps
#             every branch anyway — the flag states the intent outright).
#   --max-branches <n>
#             safety cap: if a single invocation would delete more than <n>
#             local branches (counting only those that passed the containment
#             gate), delete none of them, print a WOULD-DELETE line per
#             candidate and an ABORT line, and exit 3 — the worktrees are
#             already removed (non-destructive) but the branches are left for
#             a human to look at. Default 20; 0 disables the cap.
#
# Output contract:
#   REMOVED / DELETED / KEPT / FAILED lines as work happens — every KEPT
#   carries its reason (dirty worktree; locked by a live agent; branch tip not
#   on any remote; branch checked out elsewhere); with --sweep, a LEFTOVER
#   line per worker worktree still present after the pass and a HELD line per
#   worktree a live agent still holds; WARN if the primary checkout is in
#   detached HEAD or on a worker branch; on a cap trip, WOULD-DELETE lines
#   then an ABORT line (exit 3); final line
#   `OK removed=<n> branches_deleted=<n> kept=<n> held=<n> leftover=<n>`.
#
# Guarantees:
#   - never touches the primary checkout (first entry of `git worktree list`)
#   - never removes a worktree with uncommitted changes — staged, unstaged,
#     or untracked files are grounds to keep it and say why
#   - never removes a worktree locked by a process that is still running, or
#     one a human locked by hand; a lock whose pid is gone is stale and is
#     lifted, after which the ordinary gates above still apply
#   - never deletes main/master, a branch still checked out somewhere, or a
#     branch whose tip is not contained in a remote-tracking ref — anything
#     it deletes is restorable from the remote
#   - never deletes more than --max-branches branches in one invocation
#   - the sweep never deletes a branch that had no worktree in this pass, and
#     never matches a worktree outside .claude/worktrees/ by name
#   - if the primary checkout is in detached HEAD or checked out on a worker
#     branch (agent/*, fix/pr-*, worktree-agent-*) it prints a WARN line and
#     leaves it alone — that is the symptom of a worker having escaped its
#     worktree, and it is for a human to look at
set -euo pipefail

usage() { grep '^# ' "$0" | sed 's/^# //' >&2; exit 2; }

# user_patterns come from explicit --branch flags (caller-scoped, applied
# repo-wide); --sweep adds no name patterns — it matches worker worktrees by
# path alone, further down.
user_patterns=() shas=() keep_branches=0 sweep=0 max_branches=20
while [[ $# -gt 0 ]]; do
  case "$1" in
    --branch) [[ $# -ge 2 ]] || usage; user_patterns+=("$2"); shift 2 ;;
    --sha)    [[ $# -ge 2 ]] || usage; shas+=("$2");          shift 2 ;;
    --sweep)  sweep=1;                                        shift ;;
    --keep-branches) keep_branches=1;                         shift ;;
    --max-branches) [[ $# -ge 2 && "$2" =~ ^[0-9]+$ ]] || usage; max_branches="$2"; shift 2 ;;
    *) usage ;;
  esac
done
(( ${#user_patterns[@]} + ${#shas[@]} + sweep > 0 )) || usage

# --- parse `git worktree list --porcelain` ---------------------------------
primary="" primary_head="" primary_branch="" primary_on_branch=0
wt_path=() wt_branch=() wt_head=() wt_locked=() wt_lock_reason=()

path="" branch="" head="" locked="" is_locked=0
flush() {
  [[ -n "$path" ]] || return 0
  if [[ -z "$primary" ]]; then
    primary="$path" primary_head="$head" primary_branch="$branch"
    [[ -n "$branch" ]] && primary_on_branch=1
  else
    wt_path+=("$path") wt_branch+=("$branch") wt_head+=("$head")
    wt_locked+=("$is_locked") wt_lock_reason+=("$locked")
  fi
  path="" branch="" head="" locked="" is_locked=0
}
while IFS= read -r line; do
  case "$line" in
    "worktree "*)          path="${line#worktree }" ;;
    "HEAD "*)              head="${line#HEAD }" ;;
    "branch refs/heads/"*) branch="${line#branch refs/heads/}" ;;
    # `locked` alone (no reason given) or `locked <reason>`. A live Claude
    # worker writes `claude agent <name> (pid <n> start <n>)`.
    "locked")              is_locked=1; locked="" ;;
    "locked "*)            is_locked=1; locked="${line#locked }" ;;
    "")                    flush ;;
  esac
done < <(git worktree list --porcelain)
flush

# Operate from the primary checkout: if this script was launched from a
# worktree it is about to remove, every later git call would lose its cwd.
cd "$primary"
worker_dir="$primary/.claude/worktrees/"
is_worker_dir() {
  [[ "$1" == "$worker_dir"* ]] || return 1
  case "${1#"$worker_dir"}" in wf_*|agent-*) return 0 ;; *) return 1 ;; esac
}

# Uncommitted-path count: staged, unstaged, and untracked (non-ignored) files
# all count. If git cannot answer (broken worktree link) this reports 0 and
# the `git worktree remove` below decides.
dirty_count() { git -C "$1" status --porcelain 2>/dev/null | awk 'END { print NR }' || true; }

# The containment gate: a branch may be deleted only when its tip is
# contained in at least one remote-tracking ref — the commits provably exist
# outside refs/heads, and `git branch <name> <remote>/<name>` restores the
# ref itself. No remotes (local code host) means nothing ever passes.
on_remote() { [[ -n "$(git branch -r --contains "refs/heads/$1" 2>/dev/null)" ]]; }

# Is a pid still running? /proc is the reliable answer where it exists; `kill
# -0` elsewhere. Both are asked only to decide whether a *lock* is stale, and
# an unlocked worktree still has to pass the dirty gate before removal — so
# the worst case of a wrong answer here is a clean worktree removed a little
# early, never lost work.
pid_alive() {
  [[ "$1" =~ ^[0-9]+$ ]] || return 1
  if [[ -d /proc ]]; then [[ -d "/proc/$1" ]]; else kill -0 "$1" 2>/dev/null; fi
}

# The pid a lock reason names, if it names one: `… (pid 120795 start 849839)`.
# Prints nothing and still succeeds when there is none — under `set -e` a
# non-zero return here would kill the run at the assignment.
lock_pid() {
  [[ "$1" =~ (^|[^a-z])pid[[:space:]]+([0-9]+) ]] && echo "${BASH_REMATCH[2]}"
  return 0
}

# --- remove matching linked worktrees ---------------------------------------
# removed_branches collects the branch of every worktree actually removed —
# these are this pass's own branches, the only ones the sweep may reap
# (unless --keep-branches). Branch reaping never guesses beyond them plus
# explicit --branch globs, and the containment gate below vets every one.
removed=0 failed=0 kept=0
removed_branches=()
held_paths=()
for i in ${wt_path[@]+"${!wt_path[@]}"}; do
  match=""
  if [[ -n "${wt_branch[i]}" ]]; then
    for p in ${user_patterns[@]+"${user_patterns[@]}"}; do
      # shellcheck disable=SC2053  # glob match is intentional
      [[ "${wt_branch[i]}" == $p ]] && { match="branch ${wt_branch[i]}"; break; }
    done
  else
    for s in ${shas[@]+"${shas[@]}"}; do
      [[ "${wt_head[i]}" == "$s" ]] && { match="detached ${wt_head[i]:0:12}"; break; }
    done
  fi
  # The sweep matches by path, and by path only: every worker worktree under
  # .claude/worktrees/, branch or detached, improvised name or not. A
  # worktree outside that directory is never the sweep's to take, whatever
  # its branch is called.
  if [[ -z "$match" && $sweep -eq 1 ]] && is_worker_dir "${wt_path[i]}"; then
    if [[ -n "${wt_branch[i]}" ]]; then
      match="worker path, branch ${wt_branch[i]}"
    else
      match="worker path, detached ${wt_head[i]:0:12}"
    fi
  fi
  [[ -n "$match" ]] || continue
  [[ "${wt_path[i]}" == "$primary" ]] && continue        # paranoia guard
  [[ "${wt_branch[i]}" == main || "${wt_branch[i]}" == master ]] && continue
  # A locked worktree is someone's declared claim on it. When the lock names
  # a pid that is still running — a live Claude worker — the worktree is not
  # a leak and `git worktree remove --force` cannot take it anyway: keep it,
  # say who holds it, and let the run that owns it clean up when it exits.
  # A lock whose pid is gone is stale (the worker died): unlock and carry on
  # through the ordinary gates. A lock with no pid to check was placed by a
  # human — that one is never overridden.
  if [[ "${wt_locked[i]}" == 1 ]]; then
    lpid="$(lock_pid "${wt_lock_reason[i]}")"
    if [[ -n "$lpid" ]] && pid_alive "$lpid"; then
      echo "KEPT worktree ${wt_path[i]} ($match; locked by a live agent, pid $lpid — it is removed when that worker exits)"
      kept=$((kept + 1))
      held_paths+=("${wt_path[i]}")
      continue
    fi
    if [[ -z "$lpid" ]]; then
      echo "KEPT worktree ${wt_path[i]} ($match; locked${wt_lock_reason[i]:+ — ${wt_lock_reason[i]}}; unlock it by hand to remove)"
      kept=$((kept + 1))
      held_paths+=("${wt_path[i]}")
      continue
    fi
    git worktree unlock "${wt_path[i]}" >/dev/null 2>&1 || true
    match="$match; stale lock from dead pid $lpid"
  fi
  dirty=$(dirty_count "${wt_path[i]}")
  if [[ "$dirty" != 0 ]]; then
    echo "KEPT worktree ${wt_path[i]} ($match; dirty — $dirty uncommitted path(s); inspect and remove by hand)"
    kept=$((kept + 1))
    continue
  fi
  if git worktree remove --force "${wt_path[i]}"; then
    echo "REMOVED worktree ${wt_path[i]} ($match)"
    removed=$((removed + 1))
    [[ -n "${wt_branch[i]}" ]] && removed_branches+=("${wt_branch[i]}")
  else
    echo "FAILED worktree ${wt_path[i]} ($match)"
    failed=$((failed + 1))
  fi
done

# --- delete local branches ---------------------------------------------------
# Candidates come from two sources, both narrow by construction:
#   1. the branches of the worktrees just removed (this pass's own work);
#   2. branches matching an explicit --branch glob (caller-scoped to the run).
# Every candidate must then pass the containment gate — a tip no remote-
# tracking ref contains is (or may be) the only copy of its commits, and is
# kept no matter what matched it.
deleted=0
if (( ! keep_branches )); then
  candidates=()
  seen_branch=""
  add_candidate() {
    local b="$1"
    [[ "$b" == main || "$b" == master ]] && return
    git show-ref --verify --quiet "refs/heads/$b" || return   # already gone
    case " $seen_branch " in *" $b "*) return ;; esac
    seen_branch+=" $b"
    candidates+=("$b")
  }
  for b in ${removed_branches[@]+"${removed_branches[@]}"}; do add_candidate "$b"; done
  if (( ${#user_patterns[@]} > 0 )); then
    while IFS= read -r b; do
      for p in "${user_patterns[@]}"; do
        # shellcheck disable=SC2053
        [[ "$b" == $p ]] && { add_candidate "$b"; break; }
      done
    done < <(git for-each-ref --format='%(refname:short)' refs/heads)
  fi

  deletable=()
  for b in ${candidates[@]+"${candidates[@]}"}; do
    if on_remote "$b"; then
      deletable+=("$b")
    else
      echo "KEPT branch $b (tip not on any remote — possibly the only copy of its commits; push or delete it yourself)"
      kept=$((kept + 1))
    fi
  done

  if (( max_branches > 0 && ${#deletable[@]} > max_branches )); then
    for b in "${deletable[@]}"; do echo "WOULD-DELETE branch $b"; done
    echo "ABORT ${#deletable[@]} branches exceed --max-branches=$max_branches; deleted none. Worktrees are already removed, and every branch listed above is on the remote. Re-run with --max-branches <n> once you have confirmed the list, or delete them by hand."
    exit 3
  fi

  for b in ${deletable[@]+"${deletable[@]}"}; do
    if git branch -D "$b" >/dev/null 2>&1; then
      echo "DELETED branch $b"
      deleted=$((deleted + 1))
    else
      echo "KEPT branch $b (still checked out elsewhere)"
      kept=$((kept + 1))
    fi
  done
fi

git worktree prune

# --- leftover report ---------------------------------------------------------
# The sweep re-checks the filesystem after the prune — not git: a failed
# removal can leave a directory on disk that the prune has already dropped
# from git's metadata, and that dir must not be reported as swept. A KEPT
# (dirty) worker worktree shows up here too — the LEFTOVER line is the
# wrap-up's contract, the KEPT line above it is the reason.
leftover=$failed
if (( sweep )); then
  leftover=0
  for d in "$worker_dir"*; do
    [[ -e "$d" ]] || continue
    is_worker_dir "$d" || continue
    is_held=0
    for h in ${held_paths[@]+"${held_paths[@]}"}; do
      [[ "$d" == "$h" ]] && { is_held=1; break; }
    done
    # A worktree a live worker still holds is not a leftover: it is in use,
    # and it goes away with the process holding it. It is reported as HELD so
    # the caller can tell "a worker is still running" from "the pass failed
    # to clean up", which is the whole point of the leftover count.
    if (( is_held )); then
      echo "HELD worktree $d (its KEPT line above names the holder)"
    else
      echo "LEFTOVER worktree $d"
      leftover=$((leftover + 1))
    fi
  done
fi

if (( ! primary_on_branch )); then
  echo "WARN primary checkout $primary is in detached HEAD (${primary_head:0:12}) — a worker likely ran git outside its worktree. Left untouched; restore with: git -C '$primary' checkout main"
elif [[ "$primary_branch" == agent/* || "$primary_branch" == fix/pr-* || "$primary_branch" == worktree-agent-* ]]; then
  echo "WARN primary checkout $primary is on worker branch $primary_branch — a worker likely ran git outside its worktree. Left untouched; restore with: git -C '$primary' checkout main"
fi
held=${#held_paths[@]}
echo "OK removed=$removed branches_deleted=$deleted kept=$kept held=$held leftover=$leftover"
