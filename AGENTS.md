## AI factory and OpenSpec

This repository uses the GitHub-native AI factory (see [README](README.md)).

- Baseline specs: [openspec/specs/](openspec/specs/)
- Active and archived changes: [openspec/changes/](openspec/changes/)
- Project context and OpenSpec rules: [openspec/config.yaml](openspec/config.yaml)
- Factory roles: [.opencode/agents/](.opencode/agents/)
- OpenSpec skills: [.agents/skills/](.agents/skills/)
- Deterministic checks: [scripts/factory/checks.sh](scripts/factory/checks.sh)

Read `openspec/config.yaml` and the relevant baseline specs before planning or implementing. Implementation work follows the approved OpenSpec change and must pass `bash scripts/factory/checks.sh`.
