#!/bin/sh
# DSM Task Scheduler entry; data and source are confined to this directory.
set -eu
cd "$(dirname "$0")"
mkdir -p data
if [ -f data/collector.log ] && [ "$(wc -c < data/collector.log)" -gt 10485760 ]; then
  [ ! -f data/collector.log.2 ] || mv data/collector.log.2 data/collector.log.3
  [ ! -f data/collector.log.1 ] || mv data/collector.log.1 data/collector.log.2
  mv data/collector.log data/collector.log.1
fi
if [ "$#" -eq 0 ]; then set -- run; fi
exec docker compose run --rm --no-deps collector "$@" >> data/collector.log 2>&1
