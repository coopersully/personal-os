#!/bin/bash
# Create the installer image, retrying the transient "Resource busy" failure that
# hosted macOS runners report when a background service still holds the new volume.
set -euo pipefail
source_folder="${1:?Image source folder required}"
image="${2:?Image path required}"
attempts="${PERSONAL_OS_DMG_ATTEMPTS:-5}"
delay="${PERSONAL_OS_DMG_RETRY_DELAY:-10}"
hdiutil_bin="${PERSONAL_OS_HDIUTIL:-hdiutil}"
for ((attempt = 1; ; attempt++)); do
  status=0
  output="$("$hdiutil_bin" create -volname nohmi -srcfolder "$source_folder" -ov -format UDZO "$image" 2>&1)" || status=$?
  printf '%s\n' "$output"
  if ((status == 0)); then exit 0; fi
  if [[ "$output" != *"Resource busy"* ]] || ((attempt >= attempts)); then exit "$status"; fi
  echo "hdiutil reported Resource busy; retrying ($attempt/$attempts)" >&2
  sleep "$delay"
done
