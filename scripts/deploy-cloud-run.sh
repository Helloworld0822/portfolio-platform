#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

export GCP_PROJECT_ID="${GCP_PROJECT_ID:-portfolio-514800}"
: "${ALLOYDB_INSTANCE:?Set ALLOYDB_INSTANCE to projects/PROJECT_NUMBER/locations/REGION/clusters/CLUSTER/instances/INSTANCE}"
: "${UPLOADS_BUCKET:?Set UPLOADS_BUCKET}"
: "${FRONTEND_URL:?Set FRONTEND_URL to the public HTTPS frontend URL}"
: "${BACKEND_BASE_URL:?Set BACKEND_BASE_URL to the public HTTPS API origin}"
export GCP_REGION="${GCP_REGION:-asia-northeast3}"
export CLOUD_RUN_SERVICE="${CLOUD_RUN_SERVICE:-portfolio-platform}"
export ARTIFACT_REGISTRY_REPOSITORY="${ARTIFACT_REGISTRY_REPOSITORY:-portfolio-platform}"
export CLOUD_RUN_SERVICE_ACCOUNT="${CLOUD_RUN_SERVICE_ACCOUNT:-portfolio-runtime@${GCP_PROJECT_ID}.iam.gserviceaccount.com}"
export ADMIN_GITHUB_USERNAME="${ADMIN_GITHUB_USERNAME:-Helloworld0822}"
export CORS_ALLOWED_ORIGINS="${CORS_ALLOWED_ORIGINS:-${FRONTEND_URL%/}}"
export ALLOYDB_INSTANCE UPLOADS_BUCKET FRONTEND_URL BACKEND_BASE_URL

for variable in GCP_PROJECT_ID GCP_REGION CLOUD_RUN_SERVICE ARTIFACT_REGISTRY_REPOSITORY \
    CLOUD_RUN_SERVICE_ACCOUNT ALLOYDB_INSTANCE UPLOADS_BUCKET ADMIN_GITHUB_USERNAME \
    FRONTEND_URL BACKEND_BASE_URL CORS_ALLOWED_ORIGINS; do
    if [[ "${!variable}" == *[\'\"\$\`\\]* || "${!variable}" == *$'\n'* || "${!variable}" == *$'\r'* ]]; then
        printf 'Invalid character in %s\n' "$variable" >&2
        exit 1
    fi
done

for url in "$FRONTEND_URL" "$BACKEND_BASE_URL"; do
    if [[ "$url" != https://* ]]; then
        printf 'Public URLs must start with https://\n' >&2
        exit 1
    fi
done

for tool in docker gcloud envsubst curl; do
    command -v "$tool" >/dev/null || { printf 'Missing command: %s\n' "$tool" >&2; exit 1; }
done

image_tag="${IMAGE_TAG:-$(date -u +%Y%m%d%H%M%S)-${RANDOM}}"
image_prefix="${GCP_REGION}-docker.pkg.dev/${GCP_PROJECT_ID}/${ARTIFACT_REGISTRY_REPOSITORY}"
export API_IMAGE="${image_prefix}/api:${image_tag}"
export NGINX_IMAGE="${image_prefix}/nginx:${image_tag}"

gcloud auth configure-docker "${GCP_REGION}-docker.pkg.dev" --quiet
docker build --platform linux/amd64 -f backend/Containerfile -t "$API_IMAGE" backend
docker build --platform linux/amd64 -f nginx/Containerfile \
    --build-arg NGINX_CONFIG=nginx/cloud-run.conf \
    --build-arg "VITE_ADSENSE_CLIENT_ID=${VITE_ADSENSE_CLIENT_ID:-}" -t "$NGINX_IMAGE" .
docker push "$API_IMAGE"
docker push "$NGINX_IMAGE"

manifest="$(mktemp)"
trap 'rm -f "$manifest"' EXIT
envsubst "\${CLOUD_RUN_SERVICE} \${CLOUD_RUN_SERVICE_ACCOUNT} \${ALLOYDB_INSTANCE} \${UPLOADS_BUCKET} \${ADMIN_GITHUB_USERNAME} \${FRONTEND_URL} \${BACKEND_BASE_URL} \${CORS_ALLOWED_ORIGINS} \${API_IMAGE} \${NGINX_IMAGE}" \
    < deploy/cloud-run/service.yaml > "$manifest"
gcloud run services replace "$manifest" --project "$GCP_PROJECT_ID" --region "$GCP_REGION" --quiet

service_url="$(gcloud run services describe "$CLOUD_RUN_SERVICE" \
    --project "$GCP_PROJECT_ID" --region "$GCP_REGION" --format='value(status.url)')"
load_balancer_ip="$(gcloud compute addresses describe portfolio-public-ip \
    --global --project "$GCP_PROJECT_ID" --format='value(address)')"
public_host="${BACKEND_BASE_URL#https://}"
curl --fail --silent --show-error --retry 5 --retry-all-errors --max-time 30 \
    --resolve "${public_host}:443:${load_balancer_ip}" "${BACKEND_BASE_URL}/api/health"
printf '\nDeployed: %s\n' "$service_url"
