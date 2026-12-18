#!/usr/bin/env bash
set -euo pipefail

# Project-specific post-merge actions for auto-merged factory PRs.
# See docs/factory-hooks.md for the factory hook contract.
#
# Events created by GITHUB_TOKEN merges do not trigger new push workflows, so
# explicitly dispatch the Exo Material Pages deployment after a merge.
pr="${1:-unknown}"
gh workflow run deploy.yml --repo "$GITHUB_REPOSITORY" --ref main
echo "Dispatched deploy.yml after PR #${pr}."
