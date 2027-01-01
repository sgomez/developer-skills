#!/usr/bin/env bash
# spec-plan.sh — the /developer workflow's planning read on GitHub, as one
# command that prints one JSON object.
#
# The workflow script has no shell of its own: every read is an agent's. This
# script keeps that agent trivial — run one command, hand back its JSON — so
# mode detection, the blocker check and the per-sub-issue resume probe (open
# PR, unresolved threads) cost one small agent instead of a conversation.
#
# Read-only. GitHub only (gh + jq); other trackers produce the same object by
# following docs/agents/issue-tracker.md.
#
# Usage:
#   spec-plan.sh <issue>                 # spec mode, or single mode when the
#                                        # issue has no sub-issues
#   spec-plan.sh <spec> <subissue>       # just that sub-issue
#
# Output (stdout, one line):
#   {"mode":"spec"|"single"|"sub","spec":N,
#    "integration":{"exists":bool,"ahead":bool,"pr":{"number":N,"isDraft":bool,"unresolved":N}},
#    "tickets":[
#     {"number":N,"title":"…","labels":["…"],"complex":bool,
#      "blockers":[open blocker numbers, native links and `Blocked by` body
#                  section together],
#      "integrated":bool,
#      "prs":[{"number":N,"isDraft":bool,"unresolved":N,"base":"…"}]}]}
#   Only OPEN sub-issues are listed. `integration` (spec mode only) is the
#   integration branch agent/developer/spec-<N> — whether it exists, whether it
#   has commits main lacks, and its open PR into main, if any. `integrated`: a PR closing the sub-issue is
#   merged into that branch, its merge commit not yet on main, and the issue
#   not reopened since (spec mode only). The spec PR, which closes every
#   sub-issue, is left out of each sub-issue's prs.
#   A spec to split first has mode "split", so nothing can deliver it as it is:
#   {"mode":"split","spec":N,"split":{"done":0,"total":0},"tickets":[the spec]}
#     never split: an open issue with /to-spec's headings, no sub-issues, no
#     open PR and no open blocker
#   {"mode":"split","spec":N,"split":{"done":3,"total":7},"tickets":[]}
#     split-spec.sh stopped halfway: fewer sub-issues than their markers say
#   On failure: {"error":"…"} and exit 1.
set -uo pipefail

spec="${1:-}" sub="${2:-}"
[[ "$spec" =~ ^[0-9]+$ ]] || { echo "usage: spec-plan.sh <issue> [<subissue>]" >&2; exit 2; }
[[ -z "$sub" || "$sub" =~ ^[0-9]+$ ]] || { echo "usage: spec-plan.sh <issue> [<subissue>]" >&2; exit 2; }

die() { jq -cn --arg e "$*" '{error: $e}'; exit 1; }

repo="$(gh repo view --json owner,name --jq '.owner.login + "/" + .name' 2>/dev/null)" \
  || die "gh repo view failed"
owner="${repo%/*}" name="${repo#*/}"

# section <body> <heading-regex> — the lines under a `## <heading>` section.
section() {
  printf '%s\n' "$1" | awk -v h="$2" '
    $0 ~ "^##[#]* *" h { f = 1; next }
    /^#/ { f = 0 }
    f'
}

issue_state() { gh issue view "$1" --json state --jq .state 2>/dev/null; }

branch="agent/developer/spec-$spec" # the integration branch
in_spec=false                 # spec mode: look for integrated sub-issues

# pr_state <PR> <base> — {number,isDraft,unresolved,base} for an open PR.
pr_state() {
  local u
  u="$(gh api graphql -f query="
    { repository(owner:\"$owner\", name:\"$name\") { pullRequest(number: $1) {
        isDraft reviewThreads(first: 100) { nodes { isResolved } } } } }" \
    --jq '.data.repository.pullRequest | {isDraft, unresolved: ([.reviewThreads.nodes[] | select(.isResolved == false)] | length)}' \
    2>/dev/null)" || die "reading review threads of PR $1 failed"
  jq -c --argjson p "$1" --arg b "$2" '{number: $p, base: $b} + .' <<<"$u"
}

# ticket <N> — one sub-issue as a JSON object.
ticket() {
  local n="$1" info body complex native refs blockers b prs pr base st integrated closes reopened oid at
  info="$(gh issue view "$n" --json title,labels,body 2>/dev/null)" || die "gh issue view $n failed"
  body="$(jq -r '.body // ""' <<<"$info")"

  complex=false
  section "$body" '[Cc]omplexity' | head -3 | grep -qiE '^[[:space:]]*[*_`]*complex' && complex=true

  # Native dependency links (open ones only); an endpoint the repo lacks reads as none.
  native="$(gh api "repos/$repo/issues/$n/dependencies/blocked_by" \
    --jq '[.[] | select(.state == "open") | .number] | .[]' 2>/dev/null || true)"
  # The body fallback: every #ref in the `Blocked by` section that is still open.
  refs="$(section "$body" '[Bb]locked by' | grep -oE '#[0-9]+' | tr -d '#' | sort -un)"
  blockers="$native"
  for b in $refs; do
    [[ "$(issue_state "$b")" == "OPEN" ]] && blockers+=$'\n'"$b"
  done

  # GitHub's search is fuzzy — "Closes #8" also finds a body with only
  # "Closes #3" — so the body is checked for the exact reference.
  closes="(?i)(^|[^a-z])(close[sd]?|fix(e[sd])?|resolve[sd]?) #$n([^0-9]|$)"
  # Open PRs that close it, minus the spec PR (its head is the integration branch).
  prs="[]"
  while read -r pr base; do
    [[ -n "$pr" ]] || continue
    st="$(pr_state "$pr" "$base")" || { echo "$st"; exit 1; }
    prs="$(jq -c --argjson s "$st" '. + [$s]' <<<"$prs")"
  done < <(gh pr list --state open --search "\"Closes #$n\" in:body" --json number,baseRefName,headRefName,body \
    --jq ".[] | select(.headRefName != \"$branch\") | select(.body | test(\"$closes\")) | \"\\(.number) \\(.baseRefName)\"" 2>/dev/null)

  # Integrated: a merged PR into the branch closes it, its merge commit has not
  # reached main yet — a branch recreated after the spec PR merged inherits
  # nothing — and nobody reopened the issue since: reopened is undelivered.
  integrated=false
  if [[ "$in_spec" == true ]]; then
    reopened="$(gh api "repos/$repo/issues/$n/events" --paginate \
      --jq '.[] | select(.event == "reopened") | .created_at' 2>/dev/null | sort | tail -1)"
    while read -r oid at; do
      [[ -n "$oid" ]] || continue
      [[ "$(gh api "repos/$repo/compare/main...$oid" --jq .ahead_by 2>/dev/null)" =~ ^[1-9] ]] || continue
      [[ -n "$reopened" && ! "$reopened" < "$at" ]] && continue
      integrated=true
      break
    done < <(gh pr list --state merged --base "$branch" --search "\"Closes #$n\" in:body" --json body,mergeCommit,mergedAt \
      --jq ".[] | select(.body | test(\"$closes\")) | \"\\(.mergeCommit.oid) \\(.mergedAt)\"" 2>/dev/null)
  fi

  jq -c --argjson n "$n" --argjson complex "$complex" --argjson prs "$prs" \
    --argjson integrated "$integrated" --arg blockers "$blockers" '{
      number: $n, title: .title, labels: [.labels[].name], complex: $complex,
      blockers: ($blockers | split("\n") | map(select(. != "") | tonumber) | unique),
      integrated: $integrated, prs: $prs }' <<<"$info"
}

if [[ -n "$sub" ]]; then
  [[ "$(issue_state "$sub")" == "OPEN" ]] || { jq -cn --argjson s "$spec" '{mode: "sub", spec: $s, tickets: []}'; exit 0; }
  t="$(ticket "$sub")" || { echo "$t"; exit 1; }
  jq -cn --argjson s "$spec" --argjson t "$t" '{mode: "sub", spec: $s, tickets: [$t]}'
  exit 0
fi

children="$(gh api graphql -f query="
  { repository(owner:\"$owner\", name:\"$name\") { issue(number: $spec) {
      state subIssues(first: 50) { pageInfo { hasNextPage } nodes { number state body } } } } }" \
  --jq '.data.repository.issue' 2>/dev/null)" || die "listing the sub-issues of #$spec failed"
[[ "$(jq -r '.subIssues.pageInfo.hasNextPage' <<<"$children")" == "true" ]] \
  && die "more than 50 sub-issues: split the spec"

if [[ "$(jq '.subIssues.nodes | length' <<<"$children")" -eq 0 ]]; then
  # Single mode: the issue is its own spec.
  [[ "$(jq -r .state <<<"$children")" == "OPEN" ]] || { jq -cn --argjson s "$spec" '{mode: "single", spec: $s, tickets: []}'; exit 0; }
  t="$(ticket "$spec")" || { echo "$t"; exit 1; }
  body="$(gh issue view "$spec" --json body --jq .body 2>/dev/null)" || die "gh issue view $spec failed"
  mode=single
  if grep -qiE '^## +Problem Statement' <<<"$body" && grep -qiE '^## +Solution' <<<"$body" \
    && jq -e '.prs == [] and .blockers == []' <<<"$t" >/dev/null; then mode=split; fi
  jq -cn --arg m "$mode" --argjson s "$spec" --argjson t "$t" \
    '{mode: $m, spec: $s, tickets: [$t]} + (if $m == "split" then {split: {done: 0, total: 0}} else {} end)'
  exit 0
fi

# Closed sub-issues count: only missing ones mean the split never finished.
split="$(jq -c --arg s "$spec" '[.subIssues.nodes[] | (.body // "")
  | capture("<!-- developer-split:" + $s + ":(?<i>[0-9]+)/(?<t>[0-9]+):[0-9a-f]+ -->")]
  | {done: (map(.i) | unique | length), total: (map(.t | tonumber) | max // 0)}' <<<"$children")"
if jq -e '.done < .total' <<<"$split" >/dev/null; then
  jq -cn --argjson s "$spec" --argjson p "$split" '{mode: "split", spec: $s, split: $p, tickets: []}'
  exit 0
fi

in_spec=true
exists=false ahead=false
gh api "repos/$repo/branches/$branch" --silent >/dev/null 2>&1 && exists=true
[[ "$exists" == true && "$(gh api "repos/$repo/compare/main...$branch" --jq .ahead_by 2>/dev/null)" =~ ^[1-9] ]] && ahead=true
specpr="null"
read -r p < <(gh pr list --state open --head "$branch" --base main --json number --jq '.[0].number // empty' 2>/dev/null)
if [[ -n "${p:-}" ]]; then specpr="$(pr_state "$p" main)" || { echo "$specpr"; exit 1; }; fi
integration="$(jq -cn --argjson e "$exists" --argjson a "$ahead" --argjson p "$specpr" '{exists: $e, ahead: $a} + (if $p then {pr: $p} else {} end)')"

tickets="[]"
for n in $(jq -r '.subIssues.nodes[] | select(.state == "OPEN") | .number' <<<"$children" | sort -n); do
  t="$(ticket "$n")" || { echo "$t"; exit 1; }
  tickets="$(jq -c --argjson t "$t" '. + [$t]' <<<"$tickets")"
done
jq -cn --argjson s "$spec" --argjson i "$integration" --argjson t "$tickets" '{mode: "spec", spec: $s, integration: $i, tickets: $t}'
