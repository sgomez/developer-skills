#!/usr/bin/env bash
# Regression tests for skills/developer/scripts/split-spec.sh and for how
# spec-plan.sh tells a spec to split from one to deliver. A fake `gh` keeps the
# issues in a folder. Run directly:
#
#   bash tests/split-spec.test.sh
set -uo pipefail
S="$(cd "$(dirname "$0")/.." && pwd)/skills/developer/scripts"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
checks=0 fails=0
ok() { checks=$((checks + 1)); [[ "$2" == "$3" ]] || { fails=$((fails + 1)); echo "FAIL [$1] got: $2 | want: $3"; }; }
has() { checks=$((checks + 1)); [[ "$2" == *"$3"* ]] || { fails=$((fails + 1)); echo "FAIL [$1] got: $2 | want it to contain: $3"; }; }

mkdir "$TMP/bin" "$TMP/db"
cat > "$TMP/bin/gh" <<'GH'
#!/usr/bin/env bash
subs() { for f in "$DB"/*.json; do [[ -e "$f" ]] && cat "$f"; done | jq -cs 'map({number, state: "OPEN", body})'; }
a="$*"
case "$a" in
  "repo view"*) echo o/r ;;
  "api graphql --input -"*)
    in="$(cat)"; n=$(( $(ls "$DB" | wc -l) + 101 ))
    [[ "$n" == "${FAIL_AT:-}" ]] && { echo "HTTP 502" >&2; exit 1; }
    jq -c --argjson n "$n" '.variables.input + {number: $n}' <<<"$in" > "$DB/$n.json"; echo "$n" ;;
  "api graphql"*"{ id issue"*) jq -cn --argjson s "$(subs)" '{id: "R", issue: {id: "I42", state: "OPEN", subIssues: {nodes: $s}}}' ;;
  "api graphql"*subIssues*) jq -cn --argjson s "$(subs)" '{state: "OPEN", subIssues: {pageInfo: {hasNextPage: false}, nodes: $s}}' ;;
  "api repos/o/r/labels/"*) l="${2##*/}"; [[ "$l" == missing ]] && exit 1; echo "L_$l" ;;
  "issue view 42 --json body "*) printf '%s\n' "$SPEC_BODY" ;;
  "issue view 42 --json title,"*) jq -cn --arg b "$SPEC_BODY" '{title: "Spec", labels: [], body: $b}' ;;
  "issue view "*" --json state "*) echo OPEN ;;
  "issue view "*) jq -c '{title, labels: [], body}' "$DB/$3.json" ;;
  "pr list --state open --search"*) [[ -n "${OPEN_PR:-}" && "$a" == *"Closes #42"* ]] && echo "7 main" ;;
  "api graphql"*pullRequest*) echo '{"isDraft":true,"unresolved":0}' ;;
  *) ;;
esac
exit 0
GH
chmod +x "$TMP/bin/gh"
export PATH="$TMP/bin:$PATH" DB="$TMP/db" SPLIT_PAUSE=0
export SPEC_BODY=$'## Problem Statement\n\nx\n\n## Solution\n\ny'
split() { bash "$S/split-spec.sh" "$@" 2>&1; }
plan() { bash "$S/spec-plan.sh" 42 2>&1; }

f="$TMP/b.json"
jq -n '
  def body($c): "## What to build\n\nIt says \"hi\" and `$x`.\n\n## Acceptance criteria\n\n- [ ] a\n\n## Spec extract\n\n- d\n\n## Complexity\n\n\($c) — why";
  {spec: 42, tickets: [
    {id: 1, title: "One", human: false, blockedBy: [], body: body("standard")},
    {id: 2, title: "Two", human: true, blockedBy: [1], body: body("**complex**")},
    {id: 3, title: "Three", human: false, blockedBy: [1, 2], body: body("complex")}]}' > "$f"
bad() { jq "$1" "$f" > "$TMP/bad.json"; split check 42 "$TMP/bad.json" | jq -r .error; }

# ── check ──
ok valid "$(split check 42 "$f")" '{"total":3}'
has forward-blocker "$(bad '.tickets[0].blockedBy = [2]')" "ticket 1: blockedBy may only name earlier tickets"
has self-blocker "$(bad '.tickets[1].blockedBy = [2]')" "ticket 2: blockedBy"
has wrong-spec "$(bad '.spec = 41')" "spec is not 42"
has one-ticket "$(bad '.tickets = .tickets[:1]')" "fewer than 2"
has too-many "$(bad '.tickets = [range(51) as $i | .tickets[0] + {id: ($i + 1)}]')" "more than 50"
has id-order "$(bad '.tickets[1].id = 5')" "id is 5"
has no-extract "$(bad '.tickets[0].body |= sub("## Spec extract"; "## Other")')" '"## Spec extract" section'
has no-rating "$(bad '.tickets[0].body |= sub("standard"; "easy")')" "must start with standard or complex"
has own-blocked-by "$(bad '.tickets[0].body += "\n\n## Blocked by\n\n#1"')" "leave out Parent and Blocked by"
has no-human "$(bad 'del(.tickets[0].human)')" "human must be"
has not-json "$(echo '{' > "$TMP/bad.json"; split check 42 "$TMP/bad.json")" "not valid JSON"
has no-file "$(split publish 42 "$TMP/none.json")" "no breakdown"

# ── what the plan says before, halfway and after ──
ok unsplit-mode "$(plan | jq -c '[.mode, .split.total, .tickets[0].number]')" '["split",0,42]'
ok open-pr-is-single "$(OPEN_PR=1 plan | jq -r .mode)" single
ok plain-issue-is-single "$(SPEC_BODY='a bug' plan | jq -r .mode)" single

has missing-label "$(split publish 42 "$f" --agent-label missing)" "no label missing"
ok missing-label-creates-nothing "$(ls "$DB" | wc -l | tr -d ' ')" 0

has dies-halfway "$(FAIL_AT=103 split publish 42 "$f")" "created 2, then ticket 3 of 3 failed"
ok halfway-never-delivered "$(plan | jq -c '[.mode, .split, .tickets]')" '["split",{"done":2,"total":3},[]]'
jq '.tickets[0].title = "Other"' "$f" > "$TMP/other.json"
has other-breakdown "$(split publish 42 "$TMP/other.json")" "another breakdown"

ok resumes "$(split publish 42 "$f")" '{"total":3,"created":1,"numbers":[101,102,103]}'
ok again-is-a-no-op "$(split publish 42 "$f")" '{"total":3,"created":0,"numbers":[101,102,103]}'
ok planned "$(plan | jq -c '[.mode, [.tickets[] | [.number, .complex, .blockers]]]')" '["spec",[[101,false,[]],[102,true,[101]],[103,true,[101,102]]]]'

ok linked-and-labelled "$(jq -c '[.parentIssueId, .labelIds]' "$DB/101.json" "$DB/102.json" | tr '\n' ' ')" '["I42",["L_ready-for-agent"]] ["I42",["L_ready-for-human"]] '
has body-kept "$(jq -r .body "$DB/101.json")" 'It says "hi" and `$x`.'
has body-parent "$(jq -r .body "$DB/101.json")" $'## Parent\n\n#42'
has no-blockers "$(jq -r .body "$DB/101.json")" "None (can start immediately)"

rm "$DB"/*; echo '{"number":101,"body":"by hand"}' > "$DB/101.json"
has hand-made-children "$(split publish 42 "$f")" "already has sub-issues"

if (( fails > 0 )); then echo "FAILED: $fails of $checks"; exit 1; fi
echo "PASS: all $checks checks"
