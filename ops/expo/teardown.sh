#!/usr/bin/env bash
# Remove every exhibition resource. Dry run unless --confirm is given.
# Only touches project hw0822-expo-2026 and the expo Pages/DNS names below.
set -euo pipefail

project=hw0822-expo-2026
region=asia-northeast3
pages=(chatgend dayflow mines instadetective)
dns=(stackbox stackbox-api chatgend chatgend-api dayflow dayflow-api mines mines-api instadetective status)

confirm=false
[[ ${1:-} == --confirm ]] && confirm=true

run() {
  if $confirm; then "$@"; else echo "would run: $*"; fi
}

for s in $(gcloud run services list --project "$project" --region "$region" --format='value(metadata.name)'); do
  run gcloud run services delete "$s" --project "$project" --region "$region" -q
done
for j in $(gcloud run jobs list --project "$project" --region "$region" --format='value(metadata.name)'); do
  run gcloud run jobs delete "$j" --project "$project" --region "$region" -q
done
for p in "${pages[@]}"; do
  run npx -y wrangler pages project delete "$p" --yes
done
run npx -y wrangler delete --name expo-status --force
for d in "${dns[@]}"; do
  echo "manual: remove DNS record $d.helloworld0822.xyz in Cloudflare"
done
echo "manual: delete Neon project 'expo', Upstash database, revoke OpenAI expo key"
run gcloud projects delete "$project" -q

$confirm || echo "dry run only; pass --confirm to delete"
