#!/usr/bin/env bash
# Booth mode: keep expo Cloud Run services warm during the event.
#   expo-mode.sh on|off
set -euo pipefail

project=hw0822-expo-2026
region=asia-northeast3
services=(mines-api chatgend-api dayflow-api)

mode=${1:-}
if [[ $# -ne 1 ]]; then mode=; fi
case "$mode" in
  on) min=1 ;;
  off) min=0; services+=(stackbox-api stackbox-web stackbox-worker) ;;
  *) echo "usage: $0 on|off" >&2; exit 2 ;;
esac

declare -A health=(
  [mines-api]=/ [chatgend-api]=/health [dayflow-api]=/health
)

existing=$(gcloud run services list --project "$project" --region "$region" --format='value(metadata.name)')
if [[ -z $existing ]]; then
  echo "no Cloud Run services listed in $project/$region" >&2
  exit 1
fi

present=()
missing=()
for s in "${services[@]}"; do
  if grep -qx "$s" <<<"$existing"; then present+=("$s"); else missing+=("$s"); fi
done

if [[ $mode == on && ${#missing[@]} -gt 0 ]]; then
  echo "missing services, nothing changed: ${missing[*]}" >&2
  exit 1
fi
for s in "${missing[@]}"; do echo "skip $s (not deployed)"; done

if [[ ${#present[@]} -eq 0 ]]; then
  echo "no booth services deployed" >&2
  exit 1
fi

for s in "${present[@]}"; do
  gcloud run services update "$s" --project "$project" --region "$region" --min-instances "$min" -q >/dev/null
  echo "$s min-instances=$min"
done

if [[ $mode == on ]]; then
  failed=0
  for s in "${present[@]}"; do
    url=$(gcloud run services describe "$s" --project "$project" --region "$region" --format='value(status.url)')
    if [[ -z $url ]]; then echo "$s warm failed (no url)" >&2; failed=1; continue; fi
    code=$(curl -s -o /dev/null -m 20 -w '%{http_code}' "$url${health[$s]}" || true)
    if [[ $code == 2?? ]]; then echo "$s warm $code"; else echo "$s warm failed ($code)" >&2; failed=1; fi
  done
  if [[ $failed -ne 0 ]]; then
    echo "WARNING: warm check failed; instances remain on (min-instances=1). Run '$0 off' to turn them off." >&2
  fi
  exit $failed
fi
