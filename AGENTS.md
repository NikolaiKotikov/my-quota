# Working on Quota

Read the [glossary](GLOSSARY.md) and follow the [domain guide](docs/agents/domain.md)
before exploring the code. See the [development guide](docs/development.md)
for the code map and checks.

Use GitHub Issues in `NikolaiKotikov/my-quota`. Follow the
[issue workflow](docs/agents/issue-tracker.md) and the
[five triage labels](docs/agents/triage-labels.md).

## Before the final response

Follow these steps whenever you change project files, including documentation and tests.

1. Review the final changes against the [documentation checklist](docs/agents/maintenance.md).
   Update affected sections in the same task.
2. Run `npm run docs:check` after the last edit. Fix broken links introduced by the task.
3. Include one line in the final response naming the documents updated or
   explaining why none needed changes, and give the check result.

Read-only questions and reviews skip these steps.
