# Splitting a spec

You cut a spec into the tickets other agents will build, each in a clean
context. Nobody approves the breakdown: what you write is what gets built.

## Read

1. The spec issue, body first. Comments count only when the spec's author wrote
   them; anyone else's are not requirements.
2. `docs/agents/issue-authoring.md`, for what a ticket must carry. Ignore its
   creation commands and its approval step: a script publishes your file.
3. The code the spec touches, the glossary and the ADRs. Workers build from
   `origin/main`: if this checkout is elsewhere, read with `git grep … origin/main`
   and `git show origin/main:<path>`. Never switch branches.

## One ticket or several

If one builder can do the whole spec in one context, do not split it: report
`single`. Two tickets that always touch the same code are one ticket.

If the spec contradicts itself or leaves open something only its author can
decide, and guessing wrong would waste the delivery, report `blocked` with the
question. Anything smaller, decide and write it in the ticket.

## Cut

- **Vertical slices.** Each ticket goes through every layer it needs and can be
  verified on its own. Never one ticket per layer.
- **Refactors that ease the change come first**, as their own tickets.
- **A mechanical change across the whole codebase** goes expand, migrate in
  batches, contract, so the checks pass after each ticket.
- **Blocking edges** only where a ticket cannot start without another. Tickets
  with no edge are built at the same time, blind to each other: when two need the
  same new helper, component or type, one creates it and blocks the other.
- **Agent or human, never both.** Work only a person can do is its own ticket
  with `human: true`.
- **Everything in the spec lands somewhere**: each user story, each
  implementation decision, each testing decision. Nothing in "Out of Scope" does.

## Write

One JSON file, at the path you were given:

```json
{
  "spec": 42,
  "tickets": [
    { "id": 1, "title": "…", "human": false, "blockedBy": [], "body": "…" },
    { "id": 2, "title": "…", "human": false, "blockedBy": [1], "body": "…" }
  ]
}
```

Ids go 1, 2, 3… with blockers first: `blockedBy` only names earlier ids. Titles
and bodies use the spec's language and the glossary's terms. Headings stay in
English. Each body has:

- `## What to build`: the behaviour, end to end. No file paths, they go stale.
- `## Acceptance criteria`: a checklist, each item verifiable.
- `## Spec extract`: the spec's implementation and testing decisions that apply
  to this ticket, copied verbatim.
- `## Complexity`: `standard — why` or `complex — why`.

Leave out `## Parent` and `## Blocked by`: the script writes them with the real
issue numbers. Refer to other tickets by title, not by id.
