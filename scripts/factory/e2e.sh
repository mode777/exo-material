#!/usr/bin/env bash
set -euo pipefail

# Project-specific deterministic E2E checks for the factory.
#
# The factory runs this automatically after checks.sh passes on a conflict-free
# branch. Keep it non-interactive and safe to rerun.
#
# Agents cannot edit this file (see check_scope.py), so only humans change it.
# See docs/factory-hooks.md for the factory hook contract.

status=0

run() {
  echo "\$ $*"
  if ! "$@"; then
    status=1
  fi
}

run npm run e2e

exit "$status"
