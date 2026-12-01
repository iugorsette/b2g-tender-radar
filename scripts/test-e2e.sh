#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
project="b2g-radar-e2e-$$-${RANDOM}"
compose=(docker compose --progress quiet -p "$project" -f docker-compose.yml -f tests/compose.e2e.yml)

cleanup() {
  local status=$?
  trap - EXIT
  if (( status != 0 )); then
    "${compose[@]}" logs --tail 40 backend frontend rabbitmq >&2 || true
  fi
  if ! "${compose[@]}" down --volumes --remove-orphans; then
    if (( status == 0 )); then
      status=1
    fi
  fi
  exit "$status"
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

"${compose[@]}" up -d --build frontend
"${compose[@]}" run --rm --no-deps e2e
