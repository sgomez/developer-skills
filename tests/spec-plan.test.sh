#!/usr/bin/env bash
# Regression tests for skills/developer/scripts/spec-plan.sh — when a sub-issue
# counts as integrated. A fake `gh` on PATH answers each call already
# filtered, as the real one would after --jq. Run directly:
#
#   bash tests/spec-plan.test.sh
set -uo pipefail
SCRIPT="$(cd "$(dirname "$0")/.." && pwd)/skills/developer/scripts/spec-plan.sh"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
checks=0 fails=0

cat > "$TMP/gh" <<'GH'
#!/usr/bin/env bash
a="$*"
case "$a" in
  "repo view"*) echo o/r ;;
  "api graphql"*subIssues*) echo '{"state":"OPEN","subIssues":{"pageInfo":{"hasNextPage":false},"nodes":[{"number":2,"state":"OPEN"}]}}' ;;
  "api repos/o/r/branches/"*) exit 0 ;;
  "api repos/o/r/compare/main...agent/developer/spec-1"*) echo 1 ;;
  "api repos/o/r/compare/main...merge2"*) echo "$COMMIT_AHEAD" ;;
  "api repos/o/r/issues/2/events"*) [[ -n "$REOPENED" ]] && echo "$REOPENED" ;;
  "api repos/o/r/issues/2/dependencies"*) ;;
  "issue view 2 "*) echo '{"title":"Two","labels":[],"body":""}' ;;
  "pr list --state merged"*) echo "merge2 2026-12-01T10:00:00Z" ;;
  "pr list"*) ;;
  *) echo "unexpected gh $a" >&2; exit 1 ;;
esac
GH
chmod +x "$TMP/gh"

# integrated <commit-ahead-of-main> <reopened-at> <expected>
case_() {
  local name="$1" out got
  out="$(PATH="$TMP:$PATH" COMMIT_AHEAD="$2" REOPENED="$3" bash "$SCRIPT" 1 2>&1)"
  got="$(jq -r '.tickets[0].integrated' <<<"$out" 2>/dev/null)"
  checks=$((checks + 1))
  [[ "$got" == "$4" ]] || { fails=$((fails + 1)); echo "FAIL [$name] integrated=$got, want $4: $out"; }
}
case_ merged-into-branch-only 1 "" true
case_ merge-already-on-main   0 "" false
case_ reopened-after-merge    1 2026-12-02T09:00:00Z false
case_ reopened-before-merge   1 2026-11-30T09:00:00Z true

if (( fails > 0 )); then echo "FAILED: $fails of $checks"; exit 1; fi
echo "PASS: all $checks checks"
