# Documentation checklist

Before handing off a change, compare the result with what was present at the
start of the task. Include staged, unstaged, newly created and already committed
work from this task. Leave unrelated edits alone. Check every applicable row.

| What changed | Where to check |
| --- | --- |
| Project scope, supported providers or platforms, first steps, guide locations | [README](../../README.md) and links to the affected guides |
| Account connection, refresh, displayed metrics, settings, tray, errors or recovery | [User guide](../usage.md) |
| System dependencies, packaging, installation, upgrades or data paths | [Ubuntu installation](../../LOCAL_INSTALL.md) |
| Source layout, development setup, commands, tests or manual verification | [Development guide](../development.md) |
| Domain vocabulary or a lasting architectural decision | [Domain guide](domain.md) and [glossary](../../GLOSSARY.md) |
| Agent workflow, issue tracking or triage | [AGENTS.md](../../AGENTS.md), this checklist, [issue workflow](issue-tracker.md) or [labels](triage-labels.md) |

1. Compare the affected instructions with the final code, tests and UI labels.
   Search for the old name, command or default across the docs. Update the
   owning guide and link to it from other pages. Keep user and development
   guides in Russian, UI labels verbatim, agent instructions and glossary in English.
2. Change text only when a reader would learn something different. For example,
   changing which accounts refresh at startup affects the user guide. Extracting
   a helper with identical behavior usually needs no edits. If the user excluded
   docs, respect that scope and flag any remaining discrepancy.
3. Verify behavior and commands separately from the [offline link check](../development.md#документация).
   Finish with the [required check and report](../../AGENTS.md#before-the-final-response).
   If blocked, state what remains unverified.
