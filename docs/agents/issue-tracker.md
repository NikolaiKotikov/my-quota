# GitHub Issues

Store issues and specs in `NikolaiKotikov/my-quota`. This is a fork.
Pass `-R NikolaiKotikov/my-quota` to every `gh issue` command.

- Publish with `gh issue create --title "..." --body-file -` and a heredoc.
- Fetch with `gh issue view <n> --json number,title,body,labels,comments`.
- List with `gh issue list --state open`. Filter with `--label`.
- Use `gh issue comment` for updates and `gh issue edit` with
  `--add-label` or `--remove-label` for triage. Explain before closing.
- Link children with `--parent` and blockers with `--blocked-by` on creation.
  For existing issues use `--add-sub-issue` and `--add-blocked-by`.
  Check `--json blockedBy` for open blockers before starting.

**PRs as a request surface: no.**

## Wayfinding

Use a `wayfinder:map` issue with one sub-issue per ticket.
Label each child `wayfinder:<type>` (research, prototype, grilling or task).
Claim the first open, unassigned, unblocked child in map order with
`--add-assignee @me`. Comment with the answer, close the child and
link the result under Decisions so far in the map.
