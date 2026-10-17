#!/usr/bin/env bash
set -euo pipefail
service_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mkdir -p "${service_root}/.local/config" "${service_root}/.local/logs"
export XDG_CONFIG_HOME="${service_root}/.local/config"
export WRANGLER_WRITE_LOGS=false
export WRANGLER_LOG_PATH="${service_root}/.local/logs"
export MINIFLARE_REGISTRY_PATH="${service_root}/.local/registry"
export WRANGLER_SEND_METRICS=false
cd "${service_root}"
# Local commands only. There is deliberately no remote/deploy entry point.
for argument in "$@"; do
  case "${argument}" in --remote|--remote=*) echo 'LOCAL_ONLY' >&2; exit 64 ;; esac
done
# Phase 2A is configuration-only. Even local migration/dev commands must not use
# the owner-declared test binding until a later, separately authorized stage.
test_environment=0
previous_argument=''
for argument in "$@"; do
  if [[ "${argument}" == '--env=test' || "${argument}" == '-e=test' ||
        ( ( "${previous_argument}" == '--env' || "${previous_argument}" == '-e' ) && "${argument}" == 'test' ) ]]; then
    test_environment=1
  fi
  previous_argument="${argument}"
done
if [[ "${test_environment}" == '1' && "${1:-}" != 'types' ]]; then
  echo 'TEST_ENV_CONFIG_ONLY' >&2; exit 64
fi
case "${1:-}" in
  types) ;;
  dev) [[ " $* " == *" --local "* ]] || { echo 'LOCAL_ONLY' >&2; exit 64; } ;;
  d1)
    [[ " $* " == *" --local "* ]] || { echo 'LOCAL_ONLY' >&2; exit 64; }
    [[ "${2:-}" == 'export' || "${2:-}" == 'execute' || ( "${2:-}" == 'migrations' && "${3:-}" == 'apply' ) ]] || { echo 'LOCAL_ONLY' >&2; exit 64; }
    ;;
  deploy) [[ "$#" == '4' && "${2:-}" == '--dry-run' && "${3:-}" == '--outdir' && "${4:-}" == '.build' ]] || { echo 'DRY_RUN_ONLY' >&2; exit 64; } ;;
  *) echo 'LOCAL_ONLY' >&2; exit 64 ;;
esac
exec ../node_modules/.bin/wrangler "$@"
