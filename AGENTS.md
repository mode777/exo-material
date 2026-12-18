## AI factory

This repository uses the GitHub-native AI factory (see [README](README.md)).

- Project context and conventions: [docs/project-context.md](docs/project-context.md)
- Living requirements docs: [docs/requirements/](docs/requirements/)
- Architecture docs: [docs/architecture.md](docs/architecture.md)
- Plan template: [scripts/factory/plan_template.md](scripts/factory/plan_template.md)
- Factory roles: [.opencode/agents/](.opencode/agents/)
- Deterministic checks: [scripts/factory/checks.sh](scripts/factory/checks.sh)

Read `docs/project-context.md` and the relevant requirements and architecture docs
before planning or implementing. Plans live only in issue comments; implementation
follows the approved plan and must pass `bash scripts/factory/checks.sh`.

## Factory boundary

The AI factory (Builder, Reviewer, Planner, and all other factory agents) may not touch
the `.github/` folder. Workflows, issue templates, and repository CI configuration are
human-maintainer changes only; factory branches must leave `.github/` untouched.
