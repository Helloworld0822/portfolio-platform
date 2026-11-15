#!/bin/sh
set -eu

# Shut down the proxy too, so every container exits and the job can finish.
trap 'curl -fsS --max-time 5 -X POST http://127.0.0.1:9091/quitquitquit >/dev/null || :' EXIT

: "${DATABASE_URL:?DATABASE_URL is required}"
: "${BACKUP_BUCKET:?BACKUP_BUCKET is required}"

pg_dump --dbname="$DATABASE_URL" --format=custom --no-owner --no-acl > /tmp/portfolio.dump
checksum="$(sha256sum /tmp/portfolio.dump)"
checksum="${checksum%% *}"
metadata="$(curl -fsS --max-time 15 -H 'Metadata-Flavor: Google' \
    http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token)"
token="$(printf '%s' "$metadata" | jq -er '.access_token')"
object="${CLOUD_RUN_EXECUTION:-manual}-$(date -u +%Y%m%dT%H%M%SZ).dump"

curl --fail --silent --show-error --retry 3 --max-time 120 \
    -H "Authorization: Bearer ${token}" \
    -H 'Content-Type: application/octet-stream' \
    -H "x-goog-meta-sha256: ${checksum}" \
    --data-binary @/tmp/portfolio.dump --output /dev/null \
    "https://storage.googleapis.com/upload/storage/v1/b/${BACKUP_BUCKET}/o?uploadType=media&ifGenerationMatch=0&name=${object}"
printf 'Backup stored: gs://%s/%s\n' "$BACKUP_BUCKET" "$object"
