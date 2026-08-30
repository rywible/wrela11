## Agent skills

### Issue tracker

Issues and specs are tracked in GitHub Issues. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the five standard triage roles. See `docs/agents/triage-labels.md`.

### Domain docs

This is a single-context repository using root `CONTEXT.md` and `docs/adr/`. See `docs/agents/domain.md`.

### Change firewall

For cross-module dependencies, CI routing, kernel authority or release changes, and platform kernel-lock adoption, run the executable policy and follow `docs/agents/change-firewall.md`.

### Module checks

Work from the monorepo subfolder you are changing and run that module's `./check` command:

- `kernel/` for the Checker Contract, Required Checkers, canonical corpus material, and replay evidence.
- `corpus-platform/` for authoring, protocol, hosted corpus, client, MCP, and deployment work.
- `wrela/` for language semantics, compiler and search work, releases, and host tooling.
- `integration/` for cross-boundary and release-gate tests.

Run every affected module check for a cross-boundary change. There is no required aggregate root `./check` command.
