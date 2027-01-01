#!/usr/bin/env bash
# split-spec.sh — checks a spec's breakdown and publishes it as GitHub
# sub-issues, for the /developer workflow.
#
# Usage:
#   split-spec.sh check   <spec> <file>
#   split-spec.sh publish <spec> <file> [--agent-label L] [--human-label L]
#
# <file> is the splitter's breakdown (format in SPLIT.md). `publish` can be run
# again after a crash: each sub-issue is created already linked to the spec and
# carries a marker, `<!-- developer-split:<spec>:<id>/<total>:<hash> -->`, so
# what exists is skipped and spec-plan.sh can tell a split that never finished.
#
# Output: one JSON line, {"total":N,"created":N,"numbers":[…]} or {"error":"…"}
# with exit 1. `check` prints {"total":N}.
set -uo pipefail

usage() { echo "usage: split-spec.sh check|publish <spec> <file> [--agent-label L] [--human-label L]" >&2; exit 2; }
die() { jq -cn --arg e "$*" '{error: $e}'; exit 1; }

cmd="${1:-}" spec="${2:-}" file="${3:-}"
[[ "$cmd" == check || "$cmd" == publish ]] && [[ "$spec" =~ ^[0-9]+$ ]] && [[ -n "$file" ]] || usage
shift 3
agent_label=ready-for-agent human_label=ready-for-human
while (( $# )); do
  case "$1" in
    --agent-label) agent_label="${2:?}"; shift 2 ;;
    --human-label) human_label="${2:?}"; shift 2 ;;
    *) usage ;;
  esac
done

[[ -f "$file" ]] || die "no breakdown at $file"
jq -e . "$file" >/dev/null 2>&1 || die "$file is not valid JSON"

# Blockers must come first, which also rules out cycles.
problems="$(jq -r --argjson spec "$spec" '
  def has($h): test("(^|\n)## " + $h + " *\r?\n");
  if (.spec != $spec) then "spec is not \($spec)" else empty end,
  if ((.tickets | type) != "array") then "tickets is not a list" else
    (.tickets | length) as $n
    | (if $n < 2 then "fewer than 2 tickets" elif $n > 50 then "more than 50 tickets: the spec itself needs splitting" else empty end),
      (.tickets | to_entries[] | (.key + 1) as $id | .value
        | if type != "object" then "ticket \($id) is not an object" else
          (if .id != $id then "ticket \($id): id is \(.id), ids go 1, 2, 3… in order" else empty end),
          (if ((.title | type) != "string") or (.title | test("^\\s*$")) then "ticket \($id): no title" else empty end),
          (if (.human | type) != "boolean" then "ticket \($id): human must be true or false" else empty end),
          (if (.blockedBy | type) != "array" then "ticket \($id): blockedBy is not a list"
           elif any(.blockedBy[]; (type != "number") or . < 1 or . >= $id or . != floor) then "ticket \($id): blockedBy may only name earlier tickets"
           else empty end),
          (if (.body | type) != "string" then "ticket \($id): no body" else .body |
            (. as $b | ("What to build", "Acceptance criteria", "Spec extract") | . as $h | if ($b | has($h)) then empty else "ticket \($id): no \"## \($h)\" section" end),
            (if test("(^|\n)## Complexity *\r?\n\\s*[*_`]*(standard|complex)\\b") then empty else "ticket \($id): \"## Complexity\" must start with standard or complex" end),
            (if has("Parent") or has("Blocked by") then "ticket \($id): leave out Parent and Blocked by, the script writes them" else empty end),
            (if length > 60000 then "ticket \($id): body too long" else empty end)
           end)
          end)
  end' "$file" 2>&1)" || die "could not read $file: $problems"
[[ -z "$problems" ]] || die "$(printf '%s' "$problems" | tr '\n' ';' | sed 's/;/; /g')"

total="$(jq '.tickets | length' "$file")"
[[ "$cmd" == publish ]] || { jq -cn --argjson t "$total" '{total: $t}'; exit 0; }

hash="$(jq -cS . "$file" | git hash-object --stdin | cut -c1-8)"
repo="$(gh repo view --json owner,name --jq '.owner.login + "/" + .name' 2>/dev/null)" || die "gh repo view failed"
owner="${repo%/*}" name="${repo#*/}"

info="$(gh api graphql -f query="
  { repository(owner:\"$owner\", name:\"$name\") { id issue(number: $spec) {
      id state subIssues(first: 100) { nodes { number body } } } } }" \
  --jq '.data.repository' 2>/dev/null)" || die "reading #$spec failed"
[[ "$(jq -r '.issue.state' <<<"$info")" == OPEN ]] || die "#$spec is not open"

# "<id> <total> <hash> <number>" per sub-issue an earlier publish created.
marked="$(jq -r --arg s "$spec" '.issue.subIssues.nodes[] | .number as $n | (.body // "")
  | capture("<!-- developer-split:" + $s + ":(?<i>[0-9]+)/(?<t>[0-9]+):(?<h>[0-9a-f]+) -->")
  | "\(.i) \(.t) \(.h) \($n)"' <<<"$info")"
numbers=()
while read -r i t h n; do
  [[ -n "$i" ]] || continue
  [[ "$t" == "$total" && "$h" == "$hash" ]] || die "#$n comes from another breakdown of #$spec: delete the sub-issues of the unfinished split and run again"
  numbers[i]="$n"
done <<<"$marked"
[[ -n "$marked" || "$(jq '.issue.subIssues.nodes | length' <<<"$info")" == 0 ]] || die "#$spec already has sub-issues"

label_id() { gh api "repos/$repo/labels/$(jq -rn --arg l "$1" '$l | @uri')" --jq .node_id 2>/dev/null; }
agent_id="$(label_id "$agent_label")" && [[ -n "$agent_id" ]] || die "no label $agent_label in $repo"
human_id=""
if jq -e 'any(.tickets[]; .human)' "$file" >/dev/null; then
  human_id="$(label_id "$human_label")" && [[ -n "$human_id" ]] || die "no label $human_label in $repo"
fi

created=0
for (( i = 1; i <= total; i++ )); do
  [[ -z "${numbers[i]:-}" ]] || continue
  blocked=""
  for b in $(jq -r --argjson i "$i" '.tickets[$i - 1].blockedBy | unique[]' "$file"); do blocked+="- #${numbers[b]}"$'\n'; done
  n="$(jq -c --argjson i "$i" --argjson info "$info" --arg spec "$spec" --arg blocked "${blocked:-None (can start immediately)}" \
      --arg marker "<!-- developer-split:$spec:$i/$total:$hash -->" --arg agent "$agent_id" --arg human "$human_id" '
      .tickets[$i - 1] | {
        query: "mutation($input: CreateIssueInput!) { createIssue(input: $input) { issue { number } } }",
        variables: {input: {
          repositoryId: $info.id, parentIssueId: $info.issue.id, title: .title,
          labelIds: [if .human then $human else $agent end],
          body: "## Parent\n\n#\($spec)\n\n\(.body | sub("\\s+$"; ""))\n\n## Blocked by\n\n\($blocked | sub("\\s+$"; ""))\n\n\($marker)\n"}}}' "$file" \
    | gh api graphql --input - --jq '.data.createIssue.issue.number' 2>&1)"
  [[ "$n" =~ ^[0-9]+$ ]] || die "created $created, then ticket $i of $total failed: $n"
  numbers[i]="$n"
  created=$((created + 1))
  sleep "${SPLIT_PAUSE:-1}" # GitHub's secondary limit on content creation
done

printf '%s\n' "${numbers[@]}" | jq -cs --argjson t "$total" --argjson c "$created" '{total: $t, created: $c, numbers: .}'
