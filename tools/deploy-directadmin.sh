#!/usr/bin/env bash

set -Eeuo pipefail

: "${DIRECTADMIN_HOST:?DIRECTADMIN_HOST is required}"
: "${DIRECTADMIN_USER:?DIRECTADMIN_USER is required}"
: "${DIRECTADMIN_PASSWORD:?DIRECTADMIN_PASSWORD is required}"
: "${DIRECTADMIN_CA_BUNDLE:?DIRECTADMIN_CA_BUNDLE is required}"
: "${REMOTE_DIR:?REMOTE_DIR is required}"
: "${GITHUB_SHA:?GITHUB_SHA is required}"
: "${RUNNER_TEMP:?RUNNER_TEMP is required}"

CA_FILE="${RUNNER_TEMP}/directadmin-ca-bundle.pem"
REMOTE_PARENT="${REMOTE_DIR%/*}"
RELEASE_ROOT="${REMOTE_PARENT%/*}"
if [[ "${REMOTE_PARENT##*/}" != "public_html" || -z "${RELEASE_ROOT}" || "${RELEASE_ROOT}" == "${REMOTE_PARENT}" || "${RELEASE_ROOT}" == "/" ]]; then
  echo "REMOTE_DIR must target a public_html child so release storage can stay outside the document root." >&2
  exit 1
fi
STAGING_DIR="${RELEASE_ROOT}/.wuwa-map-release-${GITHUB_SHA}"
ROLLBACK_DIR="${RELEASE_ROOT}/.wuwa-map-rollback"
LEGACY_ROLLBACK_DIR="${REMOTE_PARENT}/.wuwa-map-rollback"
FAILED_DIR="${RELEASE_ROOT}/.wuwa-map-failed-${GITHUB_SHA}"
ARCHIVE_NAME=".wuwa-map-${GITHUB_SHA}.zip"
ARCHIVE_PATH="${RELEASE_ROOT}/${ARCHIVE_NAME}"
API_BASE="https://${DIRECTADMIN_HOST}:2222/api"
LOCAL_ARCHIVE="wuwa-map-${GITHUB_SHA}.zip"

test -s "${CA_FILE}"
test -f "${LOCAL_ARCHIVE}"
unzip -tq "${LOCAL_ARCHIVE}" >/dev/null

DA_CURL=(
  curl --silent --show-error --cacert "${CA_FILE}"
  --connect-timeout 15 --max-time 180
  --user "${DIRECTADMIN_USER}:${DIRECTADMIN_PASSWORD}"
)
PUBLIC_CURL=(
  curl --fail --silent --show-error
  --connect-timeout 15 --max-time 45
  --retry 3 --retry-delay 2 --retry-max-time 90 --retry-all-errors
)

public_get() {
  "${PUBLIC_CURL[@]}" "$@"
}

verify_public_security_headers() {
  local headers="$1"
  headers="${headers//$'\r'/}"
  grep -Eqi '^x-content-type-options:[[:space:]]*nosniff[[:space:]]*$' <<< "${headers}" || return 1
  grep -Eqi '^x-frame-options:[[:space:]]*(deny|sameorigin)[[:space:]]*$' <<< "${headers}" || return 1
  grep -Eqi '^referrer-policy:[[:space:]]*(no-referrer|strict-origin|strict-origin-when-cross-origin)[[:space:]]*$' <<< "${headers}" || return 1
  grep -Eqi '^content-security-policy:.*(default-src|script-src).*frame-ancestors' <<< "${headers}" || return 1
}

da_request() {
  local operation="$1"
  local status
  shift
  if "${DA_CURL[@]}" --fail-with-body "$@"; then
    return 0
  else
    status="$?"
  fi
  echo "DirectAdmin ${operation} request failed (curl exit ${status})." >&2
  return "${status}"
}

da_stat_status() {
  local path="$1"
  local query
  query="$(python3 - "${path}" <<'PY'
import sys
import urllib.parse

print(urllib.parse.quote(sys.argv[1], safe=""))
PY
)"
  local status=""
  local curl_status=0
  local attempt
  for attempt in 1 2 3 4; do
    curl_status=0
    status="$("${DA_CURL[@]}" \
      --max-time 30 \
      --request GET \
      --output /dev/null \
      --write-out '%{http_code}' \
      "${API_BASE}/filemanager/stat?path=${query}")" || curl_status="$?"
    if [[ "${curl_status}" == 0 && ! "${status}" =~ ^(408|429|5[0-9][0-9])$ ]]; then
      break
    fi
    if [[ "${attempt}" == 4 ]]; then
      echo "DirectAdmin stat GET failed after ${attempt} attempts (curl exit ${curl_status}, HTTP ${status:-unknown})." >&2
      if [[ "${curl_status}" != 0 ]]; then
        return "${curl_status}"
      fi
      return 1
    fi
    echo "Retrying DirectAdmin stat GET after attempt ${attempt} (curl exit ${curl_status}, HTTP ${status:-unknown})." >&2
    sleep $((attempt * 2))
  done
  # DirectAdmin reports a missing file-manager path as 409 FilemanagerOpError.
  if [[ "${status}" == 409 ]]; then
    printf '404\n'
  else
    printf '%s\n' "${status}"
  fi
}

da_remove() {
  local path="$1"
  local trash="${2:-false}"
  local payload
  payload="$(python3 - "${path}" "${trash}" <<'PY'
import json
import sys

print(json.dumps({
    "paths": [sys.argv[1]],
    "trash": sys.argv[2].lower() == "true",
}))
PY
)"
  da_request "remove" \
    --request POST \
    --header 'Content-Type: application/json' \
    --data "${payload}" \
    "${API_BASE}/filemanager-actions/remove"
}

da_move() {
  local source="$1"
  local destination="$2"
  local payload
  payload="$(python3 - "${source}" "${destination}" <<'PY'
import json
import sys

print(json.dumps({
    "source": sys.argv[1],
    "destination": sys.argv[2],
    "overwrite": False,
}))
PY
)"
  da_request "move" \
    --request POST \
    --header 'Content-Type: application/json' \
    --data "${payload}" \
    "${API_BASE}/filemanager-actions/move"
}

da_mkdir() {
  local path="$1"
  local payload
  payload="$(python3 - "${path}" <<'PY'
import json
import sys

print(json.dumps({"path": sys.argv[1]}))
PY
)"
  da_request "mkdir" \
    --request POST \
    --header 'Content-Type: application/json' \
    --data "${payload}" \
    "${API_BASE}/filemanager-actions/mkdir"
}

da_extract() {
  local source="$1"
  local destination="$2"
  local payload
  payload="$(python3 - "${source}" "${destination}" <<'PY'
import json
import sys

print(json.dumps({
    "source": sys.argv[1],
    "destinationDir": sys.argv[2],
    "members": [],
    "mergeAndOverwrite": False,
}))
PY
)"
  da_request "extract" \
    --request POST \
    --header 'Content-Type: application/json' \
    --data "${payload}" \
    "${API_BASE}/filemanager-actions/extract-archive"
}

da_upload() {
  local directory="$1"
  local name="$2"
  local directory_query
  local name_query
  directory_query="$(python3 - "${directory}" <<'PY'
import sys
import urllib.parse

print(urllib.parse.quote(sys.argv[1], safe=""))
PY
)"
  name_query="$(python3 - "${name}" <<'PY'
import sys
import urllib.parse

print(urllib.parse.quote(sys.argv[1], safe=""))
PY
)"
  da_request "upload" \
    --request POST \
    --form "file=@${LOCAL_ARCHIVE};type=application/zip" \
    "${API_BASE}/filemanager-actions/upload?dir=${directory_query}&name=${name_query}&perm=420&overwrite=true"
}

da_upload_file() {
  local directory="$1"
  local name="$2"
  local local_file="$3"
  local directory_query
  local name_query
  directory_query="$(python3 - "${directory}" <<'PY'
import sys
import urllib.parse

print(urllib.parse.quote(sys.argv[1], safe=""))
PY
)"
  name_query="$(python3 - "${name}" <<'PY'
import sys
import urllib.parse

print(urllib.parse.quote(sys.argv[1], safe=""))
PY
)"
  da_request "upload file" \
    --request POST \
    --form "file=@${local_file};type=application/octet-stream" \
    "${API_BASE}/filemanager-actions/upload?dir=${directory_query}&name=${name_query}&perm=420&overwrite=true"
}

da_chmod_directories() {
  local deploy_dir="$1"
  python3 - "${deploy_dir}" <<'PY'
import json
import os
import sys
from pathlib import Path

deploy_dir = Path(sys.argv[1])
paths = [str(deploy_dir)]
paths.extend(
    str(deploy_dir / path.relative_to("dist"))
    for path in sorted(Path("dist").rglob("*"))
    if path.is_dir()
)
for index in range(0, len(paths), 100):
    Path(f"/tmp/wuwa-map-chmod-{index}.json").write_text(
        json.dumps({"paths": paths[index:index + 100], "perm": 493}),
        encoding="utf-8",
    )
PY
  shopt -s nullglob
  local payload
  for payload in /tmp/wuwa-map-chmod-*.json; do
    da_request "chmod" \
      --request POST \
      --header 'Content-Type: application/json' \
      --data-binary "@${payload}" \
      "${API_BASE}/filemanager-actions/chmod"
    rm -f "${payload}"
  done
}

public_verify_release() {
  local site='https://accel.io.vn/wuwa-map'
  local origin='https://accel.io.vn'
  local shell
  local app_asset
  local css_asset
  local cache_version
  local response_headers
  local catalog_json
  local pack_path
  local -a pack_paths=()

  shell="$(public_get "${site}/?v=${GITHUB_SHA}")"
  response_headers="$(public_get --head "${site}/?headers=${GITHUB_SHA}")"
  if ! verify_public_security_headers "${response_headers}"; then
    echo "Public security headers do not meet the required policy floor." >&2
    printf '%s\n' "${response_headers}" >&2
    return 1
  fi
  app_asset="$(printf '%s' "${shell}" | grep -Eo '/wuwa-map/assets/index-[^" ]+\.js' | head -n 1)"
  css_asset="$(printf '%s' "${shell}" | grep -Eo '/wuwa-map/assets/index-[^" ]+\.css' | head -n 1)"
  test -n "${app_asset}"
  test -n "${css_asset}"
  test -f "dist/assets/${app_asset##*/}"
  test -f "dist/assets/${css_asset##*/}"
  public_get -o /tmp/wuwa-map-app.js "${origin}${app_asset}"
  public_get -o /tmp/wuwa-map-app.css "${origin}${css_asset}"
  test "$(sha256sum "dist/assets/${app_asset##*/}" | cut -d' ' -f1)" = "$(sha256sum /tmp/wuwa-map-app.js | cut -d' ' -f1)"
  test "$(sha256sum "dist/assets/${css_asset##*/}" | cut -d' ' -f1)" = "$(sha256sum /tmp/wuwa-map-app.css | cut -d' ' -f1)"
  public_get -o /tmp/wuwa-map-sw.js "${site}/sw.js?v=${GITHUB_SHA}"
  cmp -s dist/sw.js /tmp/wuwa-map-sw.js
  cache_version="$(sed -nE 's/.*route-switcher-v([0-9]+).*/\1/p' /tmp/wuwa-map-sw.js | head -n 1)"
  test -n "${cache_version}"
  public_get -o /tmp/wuwa-map-catalog.json "${site}/map-packs/private/catalog.json?v=${GITHUB_SHA}"
  cmp -s dist/map-packs/private/catalog.json /tmp/wuwa-map-catalog.json
  catalog_json="$(cat /tmp/wuwa-map-catalog.json)"
  test "$(printf '%s' "${catalog_json}" | jq '.maps | length')" -ge 52
  grep -Fq "route-switcher-v${cache_version}" /tmp/wuwa-map-app.js
  grep -Fq 'map-packs/private/catalog.json' /tmp/wuwa-map-app.js
  grep -Fq 'progressCompatibility' /tmp/wuwa-map-app.js
  printf '%s' "${catalog_json}" | jq -e '
    .schemaVersion == 1 and
    (.maps | length >= 52) and
    (.maps | all(.id and .pack)) and
    (.maps | all((.pack | startswith("map-packs/private/"))))
  ' >/dev/null
  mapfile -t pack_paths < <(printf '%s' "${catalog_json}" | jq -r '.maps[].pack' | sort -u)
  test "${#pack_paths[@]}" -ge 52
  for pack_path in "${pack_paths[@]}"; do
    validate_pack_path "${pack_path}"
    test -f "dist/${pack_path}"
    public_get \
      -o /tmp/wuwa-map-pack.json \
      "${site}/${pack_path}?v=${GITHUB_SHA}"
    test "$(sha256sum "dist/${pack_path}" | cut -d' ' -f1)" = "$(sha256sum /tmp/wuwa-map-pack.json | cut -d' ' -f1)"
    jq -e '
      .schemaVersion == 1 and
      (.id | type == "string") and
      (.markers | type == "array") and
      (.categories | type == "array")
    ' /tmp/wuwa-map-pack.json >/dev/null
  done
  echo "Verified ${#pack_paths[@]} production map packs."
  public_get -o /tmp/wuwa-map-tile.webp \
    "${site}/map-packs/private/maps/912/5_-5.webp?v=${GITHUB_SHA}"
  test "$(stat -c '%s' /tmp/wuwa-map-tile.webp)" -gt 0
}

validate_pack_path() {
  local pack_path="$1"
  local segment
  local -a segments=()

  [[ "${pack_path}" =~ ^map-packs/private/[A-Za-z0-9._/-]+\.json$ ]] || return 1
  IFS='/' read -r -a segments <<< "${pack_path}"
  for segment in "${segments[@]}"; do
    [[ -n "${segment}" && "${segment}" != '.' && "${segment}" != '..' ]] || return 1
  done
}

verify_staging_release() {
  local relative_path
  local remote_status
  local catalog_json
  shopt -s nullglob
  local -a required_files=(
    index.html
    .htaccess
    sw.js
    map-packs/private/catalog.json
    map-packs/private/maps/912/5_-5.webp
  )
  local -a pack_paths=()
  local -a asset_files=(dist/assets/index-*.js dist/assets/index-*.css)

  test -f dist/index.html
  test -f dist/sw.js
  test -f dist/map-packs/private/catalog.json
  test -f dist/map-packs/private/maps/912/5_-5.webp
  test -n "${asset_files[0]}"
  for relative_path in "${asset_files[@]}"; do
    required_files+=("${relative_path#dist/}")
    test -f "${relative_path}"
  done

  catalog_json="$(cat dist/map-packs/private/catalog.json)"
  printf '%s' "${catalog_json}" | jq -e '
    .schemaVersion == 1 and
    (.maps | length >= 52) and
    (.maps | all(.id and .pack)) and
    (.maps | all((.pack | startswith("map-packs/private/"))))
  ' >/dev/null
  mapfile -t pack_paths < <(printf '%s' "${catalog_json}" | jq -r '.maps[].pack' | sort -u)
  test "${#pack_paths[@]}" -ge 52
  for relative_path in "${pack_paths[@]}"; do
    validate_pack_path "${relative_path}"
    test -f "dist/${relative_path}"
    required_files+=("${relative_path}")
  done

  for relative_path in "${required_files[@]}"; do
    remote_status="$(da_stat_status "${STAGING_DIR}/${relative_path}")"
    if [[ "${remote_status}" != 200 ]]; then
      echo "Staging verification failed for ${relative_path} (HTTP ${remote_status})." >&2
      return 1
    fi
  done
  echo "Verified ${#required_files[@]} staged files before promotion."
}

public_capture_rollback_fingerprint() {
  local fingerprint_file="$1"
  local site='https://accel.io.vn/wuwa-map'
  local origin='https://accel.io.vn'
  local shell
  local app_asset
  local css_asset
  local pack_path
  local -a pack_paths=()

  shell="$(public_get "${site}/?rollback=${GITHUB_SHA}")" || return 1
  app_asset="$(printf '%s' "${shell}" | grep -Eo '/wuwa-map/assets/index-[^" ]+\.js' | head -n 1)"
  css_asset="$(printf '%s' "${shell}" | grep -Eo '/wuwa-map/assets/index-[^" ]+\.css' | head -n 1)"
  test -n "${app_asset}" || return 1
  test -n "${css_asset}" || return 1
  : > "${fingerprint_file}" || return 1
  printf 'shell %s\n' "$(printf '%s' "${shell}" | sha256sum | cut -d' ' -f1)" >> "${fingerprint_file}" || return 1

  public_get -o /tmp/wuwa-map-rollback-app.js "${origin}${app_asset}?v=rollback-${GITHUB_SHA}" || return 1
  public_get -o /tmp/wuwa-map-rollback-app.css "${origin}${css_asset}?v=rollback-${GITHUB_SHA}" || return 1
  printf 'js %s\n' "$(sha256sum /tmp/wuwa-map-rollback-app.js | cut -d' ' -f1)" >> "${fingerprint_file}" || return 1
  printf 'css %s\n' "$(sha256sum /tmp/wuwa-map-rollback-app.css | cut -d' ' -f1)" >> "${fingerprint_file}" || return 1

  public_get -o /tmp/wuwa-map-rollback-sw.js "${site}/sw.js?v=rollback-${GITHUB_SHA}" || return 1
  public_get -o /tmp/wuwa-map-rollback-catalog.json \
    "${site}/map-packs/private/catalog.json?v=rollback-${GITHUB_SHA}" || return 1
  jq -e '.schemaVersion == 1 and (.maps | length >= 52) and (.maps | all(.pack | startswith("map-packs/private/")))' \
    /tmp/wuwa-map-rollback-catalog.json >/dev/null || return 1
  printf 'sw %s\n' "$(sha256sum /tmp/wuwa-map-rollback-sw.js | cut -d' ' -f1)" >> "${fingerprint_file}" || return 1
  printf 'catalog %s\n' "$(sha256sum /tmp/wuwa-map-rollback-catalog.json | cut -d' ' -f1)" >> "${fingerprint_file}" || return 1

  mapfile -t pack_paths < <(jq -r '.maps[].pack' /tmp/wuwa-map-rollback-catalog.json | sort -u)
  test "${#pack_paths[@]}" -ge 52 || return 1
  for pack_path in "${pack_paths[@]}"; do
    validate_pack_path "${pack_path}" || return 1
    public_get -o /tmp/wuwa-map-rollback-pack.json \
      "${site}/${pack_path}?v=rollback-${GITHUB_SHA}" || return 1
    jq -e '.schemaVersion == 1 and (.markers | type == "array") and (.categories | type == "array")' \
      /tmp/wuwa-map-rollback-pack.json >/dev/null || return 1
    printf 'pack %s %s\n' "${pack_path}" "$(sha256sum /tmp/wuwa-map-rollback-pack.json | cut -d' ' -f1)" >> "${fingerprint_file}" || return 1
  done

  public_get -o /tmp/wuwa-map-rollback-tile.webp \
    "${site}/map-packs/private/maps/912/5_-5.webp?v=rollback-${GITHUB_SHA}" || return 1
  test "$(stat -c '%s' /tmp/wuwa-map-rollback-tile.webp)" -gt 0 || return 1
  printf 'tile %s\n' "$(sha256sum /tmp/wuwa-map-rollback-tile.webp | cut -d' ' -f1)" >> "${fingerprint_file}" || return 1
}

public_verify_rollback() {
  local expected_fingerprint="${RUNNER_TEMP}/wuwa-map-previous-release.sha256"
  local actual_fingerprint="${RUNNER_TEMP}/wuwa-map-rollback-actual.sha256"

  test -s "${expected_fingerprint}" || return 1
  public_capture_rollback_fingerprint "${actual_fingerprint}" || return 1
  cmp -s "${expected_fingerprint}" "${actual_fingerprint}" || return 1
}

current_moved=0
release_promoted=0

rollback_on_error() {
  local status="$?"
  local remote_status
  local rollback_status
  trap - ERR
  set +e
  if [[ "${current_moved}" != 1 && "${release_promoted}" != 1 ]]; then
    echo "Deployment failed before cutover; no new release was promoted." >&2
    exit "${status}"
  fi
  echo "Deployment failed; attempting automatic rollback."
  if [[ "${current_moved}" == 1 ]]; then
    if public_verify_rollback; then
      echo "Previous production release is still active and verified."
      exit "${status}"
    fi

    rollback_status="$(da_stat_status "${ROLLBACK_DIR}")" || {
      echo "Rollback verification failed and rollback-slot status is unavailable." >&2
      exit 1
    }
    if [[ "${rollback_status}" != 200 ]]; then
      echo "Rollback verification failed; the previous release is not available in the rollback slot." >&2
      exit 1
    fi

    remote_status="$(da_stat_status "${REMOTE_DIR}")" || {
      echo "Rollback verification failed and production status is unavailable." >&2
      exit 1
    }
    if [[ "${remote_status}" == 200 ]]; then
      if ! da_move "${REMOTE_DIR}" "${FAILED_DIR}"; then
        if ! da_remove "${REMOTE_DIR}" false; then
          echo "Could not move or remove the failed production release." >&2
          exit 1
        fi
      fi
    elif [[ "${remote_status}" != 404 ]]; then
      echo "Unexpected production status ${remote_status} during rollback." >&2
      exit 1
    fi

    if ! da_move "${ROLLBACK_DIR}" "${REMOTE_DIR}"; then
      echo "Could not restore the previous release from the rollback slot." >&2
      exit 1
    fi
    if ! public_verify_rollback; then
      echo "CRITICAL: restored production does not match the previous release fingerprint." >&2
      exit 1
    fi
    echo "Previous production release was restored and fingerprint-verified."
  elif [[ "${release_promoted}" == 1 ]]; then
    echo "CRITICAL: the release failed after promotion, but no previous release was available to roll back to." >&2
    exit 1
  fi
  exit "${status}"
}
trap rollback_on_error ERR

for path in "${STAGING_DIR}" "${FAILED_DIR}" "${ARCHIVE_PATH}"; do
  status="$(da_stat_status "${path}")"
  if [[ "${status}" == 200 ]]; then
    da_remove "${path}" false
  elif [[ "${status}" != 404 ]]; then
    echo "Unexpected DirectAdmin status ${status} for ${path}" >&2
    exit 1
  fi
done

current_status="$(da_stat_status "${REMOTE_DIR}")"
rollback_status="$(da_stat_status "${ROLLBACK_DIR}")"
if [[ "${current_status}" != 200 && "${current_status}" != 404 ]]; then
  echo "Unexpected DirectAdmin status ${current_status} for ${REMOTE_DIR}" >&2
  exit 1
fi
if [[ "${rollback_status}" != 200 && "${rollback_status}" != 404 ]]; then
  echo "Unexpected DirectAdmin status ${rollback_status} for the private rollback slot." >&2
  exit 1
fi
legacy_rollback_status="$(da_stat_status "${LEGACY_ROLLBACK_DIR}")"
if [[ "${legacy_rollback_status}" == 200 ]]; then
  if [[ "${rollback_status}" == 404 ]]; then
    echo "Moving the legacy public rollback slot outside the document root."
    da_move "${LEGACY_ROLLBACK_DIR}" "${ROLLBACK_DIR}"
    rollback_status="$(da_stat_status "${ROLLBACK_DIR}")"
    legacy_rollback_status="$(da_stat_status "${LEGACY_ROLLBACK_DIR}")"
    if [[ "${rollback_status}" != 200 || "${legacy_rollback_status}" != 404 ]]; then
      echo "Could not safely migrate the legacy public rollback slot." >&2
      exit 1
    fi
  elif [[ "${rollback_status}" == 200 ]]; then
    legacy_index_status="$(da_stat_status "${ROLLBACK_DIR}/index.html")"
    if [[ "${legacy_index_status}" != 200 ]]; then
      echo "Private rollback slot is incomplete; refusing to remove the legacy slot." >&2
      exit 1
    fi
    da_remove "${LEGACY_ROLLBACK_DIR}" false
    legacy_rollback_status=404
  else
    echo "Unexpected private rollback status ${rollback_status}." >&2
    exit 1
  fi
elif [[ "${legacy_rollback_status}" != 404 ]]; then
  echo "Unexpected legacy rollback status ${legacy_rollback_status}." >&2
  exit 1
fi
if [[ "${current_status}" == 404 && "${rollback_status}" == 200 ]]; then
  echo "Recovering production from the previous rollback slot."
  da_move "${ROLLBACK_DIR}" "${REMOTE_DIR}"
  current_status=200
  rollback_status=404
fi
if [[ "${current_status}" == 200 ]]; then
  public_capture_rollback_fingerprint "${RUNNER_TEMP}/wuwa-map-previous-release.sha256"
fi
da_mkdir "${STAGING_DIR}"
da_upload "${RELEASE_ROOT}" "${ARCHIVE_NAME}"
da_extract "${ARCHIVE_PATH}" "${STAGING_DIR}"
# DirectAdmin's archive extractor skips dotfiles; restore the tracked web policy explicitly.
da_upload_file "${STAGING_DIR}" ".htaccess" "dist/.htaccess"
da_chmod_directories "${STAGING_DIR}"
verify_staging_release

if [[ "${current_status}" == 200 ]]; then
  if [[ "${rollback_status}" == 200 ]]; then
    da_remove "${ROLLBACK_DIR}" false
  elif [[ "${rollback_status}" != 404 ]]; then
    echo "Unexpected DirectAdmin status ${rollback_status} for ${ROLLBACK_DIR}" >&2
    exit 1
  fi
  current_moved=1
  da_move "${REMOTE_DIR}" "${ROLLBACK_DIR}"
fi
da_move "${STAGING_DIR}" "${REMOTE_DIR}"
release_promoted=1
# DirectAdmin/LiteSpeed may omit dotfiles during directory moves; restore it at the live path.
da_upload_file "${REMOTE_DIR}" ".htaccess" "dist/.htaccess"
if [[ "$(da_stat_status "${REMOTE_DIR}/.htaccess")" != 200 ]]; then
  echo "The live .htaccess policy file was not created after promotion." >&2
  exit 1
fi

public_verify_release
if ! da_remove "${ARCHIVE_PATH}" false; then
  echo "Warning: release archive cleanup failed; leaving ${ARCHIVE_PATH}." >&2
fi
trap - ERR
echo "Deployment verified successfully. Previous release is retained at ${ROLLBACK_DIR}."
