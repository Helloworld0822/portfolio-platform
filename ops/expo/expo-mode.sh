#!/usr/bin/env bash
# Booth mode: keep expo Cloud Run services warm during the event.
#   expo-mode.sh on|off
set -euo pipefail

project=hw0822-expo-2026
region=asia-northeast3
services=(mines-api stackbox-api stackbox-web stackbox-worker chatgend-api dayflow-api)

mode=${1:-}
case "$mode" in
  on) min=1 ;;
  off) min=0 ;;
  *) echo "usage: $0 on|off" >&2; exit 2 ;;
esac

existing=$(gcloud run services list --project "$project" --region "$region" --format='value(metadata.name)')
present=()
for s in "${services[@]}"; do
  if grep -qx "$s" <<<"$existing"; then present+=("$s"); else echo "skip $s (not deployed)"; fi
done

for s in "${present[@]}"; do
  gcloud run services update "$s" --project "$project" --region "$region" --min-instances "$min" -q >/dev/null
  echo "$s min-instances=$min"
done

if [[ $mode == on ]]; then
  for s in "${present[@]}"; do
    url=$(gcloud run services describe "$s" --project "$project" --region "$region" --format='value(status.url)')
    curl -s -o /dev/null -m 20 -w "$s warm %{http_code} %{time_total}s\n" "$url/" || echo "$s warm failed"
  done
fi
