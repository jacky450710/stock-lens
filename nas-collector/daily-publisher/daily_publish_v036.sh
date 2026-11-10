#!/bin/sh
# Parallel candidate: does NOT overwrite the installed daily_publish.sh preview.
set -eu
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
COLLECTOR_DIR=$(CDPATH= cd -- "$HERE/.." && pwd)
R2_SYNC_DIR="$COLLECTOR_DIR/r2-sync"
MODE=preview
REUSE_PREVIEW=0
if [ -f "$HERE/settings_v036.conf" ]; then
  # Local owner-controlled non-secret configuration (not a generated command).
  . "$HERE/settings_v036.conf"
fi
case "${1:-}" in
  --acceptance|--publish-acceptance)
    for required in main.py run.sh Dockerfile docker-compose.yml config.json sectors.json; do
      [ -f "$COLLECTOR_DIR/$required" ] || { echo "REQUIRED_FILE_MISSING: $required" >&2;exit 1; }
    done
    hash=$(sha256sum "$COLLECTOR_DIR/main.py");hash=${hash%% *}
    sh "$COLLECTOR_DIR/run.sh" installation-check --expected-source-sha "$hash" || { echo 'INSTALLED_IMAGE_OR_DATABASE_CHECK_FAILED: see data/collector.log' >&2;exit 1; }
    if [ "$1" = --publish-acceptance ]; then MODE=publish;REUSE_PREVIEW=1;else MODE=preview;fi
    ;;
  '') ;;
  *) echo 'USAGE: daily_publish_v036.sh [--acceptance|--publish-acceptance]' >&2;exit 1;;
esac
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
    echo 'LOCAL_PREVIEW_PASS; inspect data/installation_report.json and data/publication_report.json; REMOTE_NOT_VERIFIED; schedule remains disabled'
    exit 0
  fi
  echo 'COLLECTOR_OR_QUALITY_GATE_FAILED: previous R2 unchanged' >> "$LOG"
  exit 1
fi
[ -d "$R2_SYNC_DIR" ] || { echo 'EXISTING_R2_SYNC_DIRECTORY_REQUIRED' >> "$LOG";exit 1; }
SYNC_CANON=$(CDPATH= cd -- "$R2_SYNC_DIR" && pwd)
DATA_CANON=$(CDPATH= cd -- "$COLLECTOR_DIR/data" && pwd)
case "$DATA_CANON" in "$SYNC_CANON"|"$SYNC_CANON"/*) echo 'CLOUD_SYNC_MUST_NOT_WATCH_DATABASE_DIRECTORY' >> "$LOG";exit 1;; esac
# Validate read-only configuration before staging or touching the sync folder.
sh "$COLLECTOR_DIR/run.sh" cloud-verify --phase preflight || { echo 'READ_ONLY_R2_VERIFICATION_CONFIG_REQUIRED: no handoff' >> "$LOG";exit 1; }
# Bounded immutable releases. Existing upload-only Cloud Sync cannot delete
# remote objects: refuse at the cap; never silently recycle or erase a release.
NAMESPACE="$R2_SYNC_DIR/nas-v036"
if [ -d "$NAMESPACE" ]; then
  used=$(du -sk "$NAMESPACE" | awk '{print $1}')
  count=$(find "$NAMESPACE/manifests" -type f -name '*.json' 2>/dev/null | wc -l)
  if [ "$REUSE_PREVIEW" -eq 1 ]; then
    [ "$used" -lt 2097152 ] && [ "$count" -le 31 ] || { echo 'REMOTE_RETENTION_OR_CAPACITY_REVIEW_REQUIRED: keep previous' >> "$LOG";exit 1; }
  else
    [ "$used" -lt 1966080 ] && [ "$count" -lt 31 ] || { echo 'REMOTE_RETENTION_OR_CAPACITY_REVIEW_REQUIRED: keep previous' >> "$LOG";exit 1; }
  fi
fi
free=$(df -Pk "$R2_SYNC_DIR" | awk 'END {print $4}')
[ "$free" -ge 2097152 ] || { echo 'NAS_FREE_SPACE_BELOW_2_GIB: keep previous' >> "$LOG";exit 1; }
if [ "$REUSE_PREVIEW" -eq 1 ]; then
  sh "$COLLECTOR_DIR/run.sh" daily-publish --stage --reuse-preview --retained-acceptance || { echo 'NO_VALID_RETAINED_ACCEPTANCE_GENERATION: do not publish' >> "$LOG";exit 1; }
else
  sh "$COLLECTOR_DIR/run.sh" daily-publish --stage || { echo 'QUALITY_GATE_FAILED: do not publish' >> "$LOG";exit 1; }
fi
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
  # Never expose the candidate pointer before immutable remote objects verify.
  [ "$rel" != nas-v036/latest.json ] || continue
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
# Cloud Sync may upload in any order. GET every expected object first.
sh "$COLLECTOR_DIR/run.sh" cloud-verify --phase objects || { echo 'REMOTE_OBJECTS_NOT_VERIFIED: previous latest pointer retained' >> "$LOG";exit 1; }
pointer="$STAGE/nas-v036/latest.json"
expected=$(cat "$STAGE/pointer.sha256")
case "$expected" in ''|*[!0-9a-f]*) exit 1;; esac
[ "${#expected}" -eq 64 ] || exit 1
actual=$(sha256sum "$pointer");actual=${actual%% *}
[ "$actual" = "$expected" ] || { echo 'VERIFIED_POINTER_HASH_MISMATCH' >> "$LOG";exit 1; }
tmp="$TMP/verified-latest.json"
cp "$pointer" "$tmp"
actual=$(sha256sum "$tmp");actual=${actual%% *}
[ "$actual" = "$expected" ] || exit 1
mv "$tmp" "$R2_SYNC_DIR/nas-v036/latest.json"
# Verify the remote pointer plus immutable objects again. No SDK upload/write.
sh "$COLLECTOR_DIR/run.sh" cloud-verify --phase pointer || { echo 'REMOTE_POINTER_NOT_CONFIRMED: see remote_verification.json; do not claim rollback or success' >> "$LOG";exit 1; }
printf '%s GEN=%s REMOTE_RELEASE_AND_POINTER_VERIFIED\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$GEN" >> "$LOG"
echo 'REMOTE_RELEASE_AND_POINTER_VERIFIED; sitesChanged=false; schedule not enabled by this command'
