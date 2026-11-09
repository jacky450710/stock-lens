#!/bin/sh
# Parallel candidate: does NOT overwrite the installed daily_publish.sh preview.
set -eu
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
COLLECTOR_DIR=$(CDPATH= cd -- "$HERE/.." && pwd)
R2_SYNC_DIR="$COLLECTOR_DIR/r2-sync"
MODE=preview
if [ -f "$HERE/settings_v036.conf" ]; then
  # Local owner-controlled non-secret configuration (not a generated command).
  . "$HERE/settings_v036.conf"
fi
case "$MODE" in preview|publish) ;; *) echo 'INVALID_PUBLISHER_MODE' >&2; exit 1;; esac
LOCK="$HERE/.running-v036"
if ! mkdir "$LOCK" 2>/dev/null; then
  if [ -f "$LOCK/pid" ]; then
    oldpid=$(cat "$LOCK/pid")
    case "$oldpid" in ''|*[!0-9]*) echo 'PUBLISHER_LOCK_REQUIRES_REVIEW' >&2;exit 1;; esac
    if kill -0 "$oldpid" 2>/dev/null; then echo 'ANOTHER_DAILY_PUBLISHER_ACTIVE' >&2;exit 1;fi
    rm -f "$LOCK/pid"
    rmdir "$LOCK" || exit 1
    mkdir "$LOCK" || exit 1
  else echo 'PUBLISHER_LOCK_REQUIRES_REVIEW' >&2;exit 1;fi
fi
printf '%s\n' "$$" > "$LOCK/pid"
trap 'rm -f "$LOCK/pid"; rmdir "$LOCK" 2>/dev/null || true' 0
trap 'exit 130' INT TERM
LOG="$COLLECTOR_DIR/data/daily-publisher.log"
printf '%s MODE=%s START\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$MODE" >> "$LOG"
if [ "$MODE" = preview ]; then
  if sh "$COLLECTOR_DIR/run.sh" daily-publish --preview; then
    echo 'PREVIEW_READY: no files copied to Cloud Sync' >> "$LOG"
    exit 0
  fi
  echo 'COLLECTOR_OR_QUALITY_GATE_FAILED: previous R2 unchanged' >> "$LOG"
  exit 1
fi
[ -d "$R2_SYNC_DIR" ] || { echo 'EXISTING_R2_SYNC_DIRECTORY_REQUIRED' >> "$LOG";exit 1; }
SYNC_CANON=$(CDPATH= cd -- "$R2_SYNC_DIR" && pwd)
DATA_CANON=$(CDPATH= cd -- "$COLLECTOR_DIR/data" && pwd)
case "$DATA_CANON" in "$SYNC_CANON"|"$SYNC_CANON"/*) echo 'CLOUD_SYNC_MUST_NOT_WATCH_DATABASE_DIRECTORY' >> "$LOG";exit 1;; esac
sh "$COLLECTOR_DIR/run.sh" daily-publish --stage || { echo 'QUALITY_GATE_FAILED: do not publish' >> "$LOG";exit 1; }
GEN=$(cat "$COLLECTOR_DIR/data/publish-current")
case "$GEN" in ''|*[!0-9T]*) echo 'INVALID_GENERATION' >> "$LOG";exit 1;; esac
STAGE="$COLLECTOR_DIR/data/publish-staging/$GEN"
PLAN="$STAGE/transfer.tsv"
[ -f "$PLAN" ] || { echo 'VALIDATED_TRANSFER_PLAN_MISSING' >> "$LOG";exit 1; }
TMP="$HERE/.transfer-v036/$GEN"
mkdir -p "$TMP"
# Atomic rename is permitted only on the same NAS filesystem; never stage a
# partially copied or unverified temporary file inside the Cloud Sync source.
[ "$(stat -c %d "$TMP")" = "$(stat -c %d "$R2_SYNC_DIR")" ] || { echo 'STAGING_AND_SYNC_MUST_SHARE_FILESYSTEM' >> "$LOG";exit 1; }
TAB=$(printf '\t')
while IFS="$TAB" read -r hash rel; do
  case "$hash" in ''|*[!0-9a-f]*) echo 'INVALID_TRANSFER_HASH' >> "$LOG";exit 1;; esac
  [ "${#hash}" -eq 64 ] || exit 1
  case "$rel" in *..*|/*|*' '*|'') echo 'INVALID_TRANSFER_PATH' >> "$LOG";exit 1;; esac
  case "$rel" in nas-v036/generations/*.json|nas-v036/manifests/*.json|nas-v036/latest.json) ;; *) echo 'FILE_NOT_ALLOWED_FOR_CLOUD_SYNC' >> "$LOG";exit 1;; esac
  src="$STAGE/$rel"
  [ -f "$src" ] && [ ! -L "$src" ] || exit 1
  actual=$(sha256sum "$src");actual=${actual%% *}
  [ "$actual" = "$hash" ] || { echo 'STAGE_HASH_MISMATCH' >> "$LOG";exit 1; }
  tmp="$TMP/$rel"
  mkdir -p "$(dirname "$tmp")" "$(dirname "$R2_SYNC_DIR/$rel")"
  cp "$src" "$tmp"
  actual=$(sha256sum "$tmp");actual=${actual%% *}
  [ "$actual" = "$hash" ] || { echo 'COPY_HASH_MISMATCH' >> "$LOG";exit 1; }
  mv "$tmp" "$R2_SYNC_DIR/$rel"
done < "$PLAN"
printf '%s GEN=%s LOCAL_HANDOFF_COMPLETE REMOTE_NOT_VERIFIED\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$GEN" >> "$LOG"
# Cloud Sync may upload objects out of order. Consumers MUST verify the whole
# generation and fall back; this exit code is not a remote upload receipt.
