## Repository components

- **AI factory** (`.github/`, `.opencode/agents/`, `scripts/factory/`): workflows,
  issue templates, role agents, and deterministic checks. See
  [scripts/factory/checks.sh](scripts/factory/checks.sh).
- **Plugin SDK** (`sdk/`, `@exo/plugin-sdk` including `@exo/plugin-sdk/testing`):
  the vendored typed client for the Exo plugin protocol. See
  [sdk/README.md](sdk/README.md) and [sdk/AGENTS.md](sdk/AGENTS.md).
- **Exo Material plugin** (`plugin/`): the material editor pages, source, and
  manifest. See [plugin/README.md](plugin/README.md) and
  [plugin/AGENTS.md](plugin/AGENTS.md).

## AI factory

This repository uses the GitHub-native AI factory (see [README](README.md)).

- Project context and conventions: [docs/project-context.md](docs/project-context.md)
- Living requirements docs: [docs/requirements/](docs/requirements/)
- Architecture docs: [docs/architecture.md](docs/architecture.md)
- Plan template: [scripts/factory/plan_template.md](scripts/factory/plan_template.md)
- Factory roles: [.opencode/agents/](.opencode/agents/)
- Deterministic checks: [scripts/factory/checks.sh](scripts/factory/checks.sh)
- E2E checks: [scripts/factory/e2e.sh](scripts/factory/e2e.sh)
- Project post-merge hook: [scripts/factory/post_merge.sh](scripts/factory/post_merge.sh)
- Hook contracts: [docs/factory-hooks.md](docs/factory-hooks.md)

Read `docs/project-context.md` and the relevant requirements and architecture docs
before planning or implementing. Plans live only in issue comments; implementation
follows the approved plan and must pass `bash scripts/factory/checks.sh`.

## Factory boundary

The AI factory (Builder, Reviewer, Planner, and all other factory agents) may not touch
the `.github/` folder. Workflows, issue templates, and repository CI configuration are
human-maintainer changes only; factory branches must leave `.github/` untouched.
