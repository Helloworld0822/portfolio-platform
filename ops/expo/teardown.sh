#!/usr/bin/env bash
# Dry run unless --confirm is given.
set -euo pipefail

project=hw0822-expo-2026
region=asia-northeast3
services=(mines-api stackbox-api stackbox-web stackbox-worker chatgend-api dayflow-api)
ownership_label=expo
ownership_value=2026

confirm=false
case "$#:${1:-}" in
  0:) ;;
  1:--confirm) confirm=true ;;
  *) echo "usage: $0 [--confirm]" >&2; exit 2 ;;
esac

run() {
  if $confirm; then "$@"; else echo "would run: $*"; fi
}

for service in "${services[@]}"; do
  owner=$(gcloud run services describe "$service" --project "$project" --region "$region" --format="value(metadata.labels.$ownership_label)" 2>/dev/null || true)
  if [[ $owner == "$ownership_value" ]]; then
    run gcloud run services delete "$service" --project "$project" --region "$region" -q
  elif [[ -z $owner ]]; then
    echo "skip $service (not deployed or missing ownership label)"
  else
    echo "skip $service (ownership label is $owner)"
  fi
done

echo "manual: review Cloudflare Pages, Worker, DNS, Neon, Upstash, and OpenAI expo credentials"

$confirm || echo "dry run only; pass --confirm to delete"
