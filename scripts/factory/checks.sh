#!/usr/bin/env bash
set -euo pipefail

# Project-specific deterministic checks for the factory.
#
# The PR gate runs this script, and the Builder is instructed to run it too.
# Keep it non-interactive and safe to rerun.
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

run npm test
run npm run lint
run npm run typecheck
run npm run build

exit "$status"
