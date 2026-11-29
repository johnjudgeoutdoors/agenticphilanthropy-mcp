#!/usr/bin/env bash
# Download IRS Publication 78 and the automatic revocation list into ./data.
# Both are free public files from the IRS Tax Exempt Organization Search bulk downloads.
# The IRS refreshes them monthly; rerun this script on a schedule.
set -euo pipefail
DIR="${IRS_DATA_DIR:-data}"
mkdir -p "$DIR"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

fetch () {
  local url="$1" out="$2"
  echo "Downloading $url"
  curl -fsSL "$url" -o "$TMP/file.zip"
  unzip -p "$TMP/file.zip" > "$DIR/$out"
  echo "Wrote $DIR/$out ($(wc -l < "$DIR/$out") lines)"
}

fetch "https://apps.irs.gov/pub/epostcard/data-download-pub78.zip" pub78.txt
fetch "https://apps.irs.gov/pub/epostcard/data-download-revocation.zip" revocation.txt
