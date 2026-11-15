# Cloud Run 배포

기본 배포 대상은 Rust API와 React 프론트엔드다. Forge override는 사용하지 않는다.
nginx(8080), API(8081), AlloyDB Auth Proxy(5432)는 하나의 Cloud Run 서비스에서
localhost로 통신한다. PostgreSQL은 도쿄의 AlloyDB Express 18,
`/app/uploads`는 비공개 Cloud Storage 버킷,
인증 정보는 Secret Manager를 사용한다. 기존 `/api/*`, `/uploads/*` URL은 유지된다.

차단 스냅샷과 rate limiter가 메모리에 있으므로 최대 인스턴스는 1개다.
최소 인스턴스는 0개이며 요청 기반으로 CPU를 과금한다. 프록시는 CPU 제한에 맞춰
`--lazy-refresh`를 사용한다. Express도 유휴 시 컴퓨트가 0으로 축소된다.
저장소와 로드 밸런서 요금은 별도다. 기동 시와 시간별 GitHub 메타데이터 갱신은
CPU가 할당되는 동안의 best-effort 작업이며 유휴 상태의 정시 실행은 보장하지 않는다.
여러 인스턴스로 확장하려면 먼저 차단 스냅샷 동기화와 공유 rate limiter가 필요하다.
배포 중에는 이전·새 revision이 잠시 공존할 수 있으므로 관리 작업은 배포 완료 후 수행한다.

## 1. GCP 리소스 준비

2026-11-15 운영 전환을 완료했다. 프로젝트는 `portfolio-514800`, 리전은
`asia-northeast3`, Cloud Run 서비스는 `portfolio-platform`이다. AlloyDB Express는
도쿄 `asia-northeast1`의 `portfolio-express/portfolio-primary`,
업로드 버킷은 `portfolio-514800-portfolio-uploads`이며,
루트·portfolio·blog DNS는 로드 밸런서 `34.49.1.79`를 가리킨다.
최종 복원에서 8개 테이블의 행 수와 내용 해시가 원본과 일치했고, 첨부 PDF는
Cloud Run 인스턴스 교체 후에도 SHA-256이 동일했다. 기존 Compose 컨테이너는
종료했으며 원본 볼륨을 보존했다. 원격의 기존 SSH Deploy 워크플로는 중지 상태다.
Cloud Run 워크플로 변경과 OIDC 설정을 적용한 뒤에만 다시 활성화한다.

결제가 활성화된 GCP 프로젝트와 Docker, Google Cloud CLI, `envsubst`
(`sudo apt-get install gettext-base`), curl이 필요하다. 저장소 루트에서 실행한다.

```bash
gcloud auth login
export GCP_PROJECT_ID=portfolio-514800
export GCP_REGION=asia-northeast3
export CLOUD_RUN_SERVICE=portfolio-platform
export ARTIFACT_REGISTRY_REPOSITORY=portfolio-platform
export CLOUD_RUN_SERVICE_ACCOUNT="portfolio-runtime@${GCP_PROJECT_ID}.iam.gserviceaccount.com"
export ALLOYDB_REGION=asia-northeast1
export ALLOYDB_CLUSTER=portfolio-express
project_number="$(gcloud projects describe "$GCP_PROJECT_ID" --format='value(projectNumber)')"
export ALLOYDB_INSTANCE="projects/${project_number}/locations/${ALLOYDB_REGION}/clusters/${ALLOYDB_CLUSTER}/instances/portfolio-primary"
export UPLOADS_BUCKET="${GCP_PROJECT_ID}-portfolio-uploads"
gcloud config set project "$GCP_PROJECT_ID"
gcloud services enable run.googleapis.com artifactregistry.googleapis.com \
  alloydb.googleapis.com compute.googleapis.com cloudscheduler.googleapis.com \
  secretmanager.googleapis.com iam.googleapis.com \
  iamcredentials.googleapis.com sts.googleapis.com

gcloud artifacts repositories create "$ARTIFACT_REGISTRY_REPOSITORY" \
  --repository-format=docker --location="$GCP_REGION"
gcloud iam service-accounts create portfolio-runtime
gcloud storage buckets create "gs://${UPLOADS_BUCKET}" --location="$GCP_REGION" \
  --uniform-bucket-level-access --public-access-prevention
gcloud storage buckets add-iam-policy-binding "gs://${UPLOADS_BUCKET}" \
  --member="serviceAccount:${CLOUD_RUN_SERVICE_ACCOUNT}" --role=roles/storage.objectUser
gcloud projects add-iam-policy-binding "$GCP_PROJECT_ID" \
  --member="serviceAccount:${CLOUD_RUN_SERVICE_ACCOUNT}" --role=roles/alloydb.client
gcloud projects add-iam-policy-binding "$GCP_PROJECT_ID" \
  --member="serviceAccount:${CLOUD_RUN_SERVICE_ACCOUNT}" --role=roles/serviceusage.serviceUsageConsumer
```

Express는 PostgreSQL 18, 단일 존 1 vCPU/4 GB로 시작하며 최대 저장 공간은 20 GB다.
서울 리전을 지원하지 않아 도쿄를 사용한다. Preview이며 HA, 자동 백업, PITR을
지원하지 않는다. 아래 일일 Cloud Run Job 백업을 반드시 함께 구성한다.

```bash
gcloud components install beta --quiet
read -r -s -p 'Initial postgres password: ' admin_password
printf '\n'
printf '%s' "$admin_password" | gcloud secrets create portfolio-alloydb-admin-password --data-file=-
gcloud beta alloydb clusters create "$ALLOYDB_CLUSTER" --enable-express \
  --region="$ALLOYDB_REGION" --project="$GCP_PROJECT_ID" --password="$admin_password"
unset admin_password
gcloud beta alloydb instances create portfolio-primary --cluster="$ALLOYDB_CLUSTER" \
  --region="$ALLOYDB_REGION" --project="$GCP_PROJECT_ID" --instance-type=PRIMARY \
  --cpu-count=1 --availability-type=ZONAL --enable-public-dns --require-connectors
```

생성 operation 완료와 실제 SQL 접속 성공을 확인한 뒤 원본 쓰기를 중단한다.
Public DNS를 사용하고 Authorized external networks는 비워 둔다.
인증 프록시 연결만 허용하며 Express에는 별도의 VPC 피어링이 필요하지 않다.
Cloud Run은 런타임 서비스 계정으로 프록시를 인증하므로 별도 키 파일이나
VPC egress 커넥터가 필요하지 않다. API의 `NoTls` 연결은 같은 인스턴스의
loopback에만 사용되며 프록시와 AlloyDB 사이는 mTLS로 암호화된다.

아래 연결 절차로 관리용 프록시를 실행한 후 DB `portfolio_blog`와 일반 로그인
사용자 `blog`를 만들고 DB 소유권을 준다. `blog` 비밀번호는 URI 인코딩이 필요 없는
랜덤 값을 사용한다. 관리용 `postgres` 비밀번호는 별도 시크릿에 보관한다.
아래 비밀번호와 동일한 값으로 `postgres` 연결에서 `CREATE ROLE blog LOGIN PASSWORD ...`를
실행하고 `GRANT blog TO postgres WITH SET TRUE` 후 `CREATE DATABASE portfolio_blog OWNER blog`를
실행한다. PostgreSQL의 역할 소유권 제약 때문에 이 membership이 필요하며,
`blog`에 관리용 역할을 부여할 필요는 없다.

```bash
db_password="$(openssl rand -hex 32)Aa1!"
printf '%s' "host=127.0.0.1 port=5432 user=blog password=${db_password} dbname=portfolio_blog sslmode=disable" \
  | gcloud secrets create portfolio-database-url --data-file=-
unset db_password
```

이 연결 문자열은 같은 Cloud Run 인스턴스의 AlloyDB Auth Proxy를 가리킨다.
API 시작 시 마이그레이션이 자동 적용되며 DB advisory lock으로 동시 시작을 직렬화한다.

나머지 시크릿도 등록한다. 기존 로그인을 유지하려면 기존 JWT 서명 키를 입력한다.
GitHub OAuth App의 Client ID/Secret은 기존 값을 재사용할 수 있다.

```bash
for secret in portfolio-jwt-secret portfolio-github-client-id portfolio-github-client-secret portfolio-github-token; do
  read -r -s -p "${secret}: " secret_value
  printf '\n'
  printf '%s' "$secret_value" | gcloud secrets create "$secret" --data-file=-
done
unset secret_value
for secret in portfolio-database-url portfolio-jwt-secret portfolio-github-client-id portfolio-github-client-secret portfolio-github-token; do
  gcloud secrets add-iam-policy-binding "$secret" \
    --member="serviceAccount:${CLOUD_RUN_SERVICE_ACCOUNT}" --role=roles/secretmanager.secretAccessor
done
```

시크릿을 변경할 때는 `gcloud secrets versions add NAME --data-file=FILE` 후 재배포한다.
템플릿은 `latest`를 참조하므로 시크릿 변경 뒤에는 새 인스턴스가 다른 값을 읽을 수 있다.
엄격한 revision 롤백이 필요하면 `service.yaml`의 `key`를 숫자 버전으로 고정한다.
`portfolio-github-token`은 기존 서버의 `GITHUB_TOKEN`을 옮겨 비공개 저장소 조회와
메타데이터 갱신을 유지한다. 토큰 값은 커밋하지 않는다.

## 2. 기존 데이터 이전

먼저 AlloyDB의 대상 DB를 준비하고, 실제 도메인 전환 직전에는 기존 사이트의 글·댓글·문의·업로드
쓰기를 중단한 상태에서 최종 복사한다. 새 DB는 애플리케이션을 시작하기 전에 복원한다.
아래 명령은 기존 데이터를 읽으며 원본 볼륨을 수정하지 않는다.

```bash
umask 077
docker compose exec -T postgres sh -c \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-acl' > /tmp/portfolio-blog.dump
```

[AlloyDB Auth Proxy](https://docs.cloud.google.com/alloydb/docs/auth-proxy/connect)를
설치하고 별도 터미널에서 실행한다. 로컬 5432의 기존 PostgreSQL과 겹치지 않게 한다.
실행 계정에는 `roles/alloydb.client`, `roles/serviceusage.serviceUsageConsumer`와
Application Default Credentials가 필요하다.

```bash
gcloud auth application-default login
alloydb-auth-proxy --public-ip --address 127.0.0.1 --port 5433 "$ALLOYDB_INSTANCE"
```

다른 터미널에서 PostgreSQL 18의 도구로 복원한다. `-W`는 AlloyDB의 postgres
비밀번호를 묻는다. SQL 덤프에는 연락처 등 비공개 데이터가 있으므로 복사 후 안전하게 보관한다.

```bash
psql -h 127.0.0.1 -p 5433 -U postgres -W -d portfolio_blog \
  -v ON_ERROR_STOP=1 -c 'GRANT ALL ON DATABASE portfolio_blog TO blog; GRANT USAGE, CREATE ON SCHEMA public TO blog'
pg_restore -h 127.0.0.1 -p 5433 -U blog -W -d portfolio_blog \
  --no-owner --no-acl --no-comments --exit-on-error --single-transaction /tmp/portfolio-blog.dump

upload_copy="$(mktemp -d)"
docker cp portfolio-platform-api-1:/app/uploads/. "$upload_copy/"
gcloud storage rsync --recursive "$upload_copy" "gs://${UPLOADS_BUCKET}"
```

복원은 `blog`로 실행해 테이블 소유권을 API 사용자에게 준다. 비밀번호는
`portfolio-database-url` 시크릿에 저장된 값을 사용한다. 파일은 버킷 루트에
복사해야 기존 `/uploads/{uuid}.{ext}`가 동작한다.
`--no-comments`는 공급자 소유의 `google_ml_integration` 등 기존 확장에 대한
COMMENT 권한 오류를 피한다. 앱 데이터의 댓글 테이블에는 영향을 주지 않는다.
2026-11-15의 PG16→Express PG18 이전에서 8개 테이블의 행 수와 내용 해시가 일치했다.

## 3. 수동 배포

```bash
export FRONTEND_URL=https://blog.helloworld0822.xyz/
export BACKEND_BASE_URL=https://blog.helloworld0822.xyz
export CORS_ALLOWED_ORIGINS=https://portfolio.helloworld0822.xyz,https://blog.helloworld0822.xyz
bash scripts/deploy-cloud-run.sh
```

스크립트는 두 이미지를 linux/amd64로 빌드하고 Artifact Registry에 푸시한 뒤
Cloud Run 서비스를 적용한다. 예약 주소 `portfolio-public-ip`로 DNS를 우회해
`BACKEND_BASE_URL`의 `/api/health`를 검사하므로 최초 DNS 전환 전에도 검증할 수 있다.
새 배포에는 트래픽 100%를 넘긴다. `run.app`의 외부 직접 접근은 ingress 정책으로 차단한다.
OAuth는 `BACKEND_BASE_URL`의 도메인이 연결된 후 정상 동작한다.
`ADMIN_GITHUB_USERNAME`, `VITE_ADSENSE_CLIENT_ID`, `IMAGE_TAG`를 선택적으로 지정할 수 있다.
로컬 `.env`는 읽거나 업로드하지 않는다. 수동 실행자에게도 다음 절의 배포 권한이 필요하다.

## 4. GitHub Actions 인증

배포 워크플로는 성공한 `main` push CI의 정확한 커밋을 배포한다. 수동 실행도 main에서만 허용한다.
SSH 키 대신 Workload Identity Federation을 사용한다.
관리자 계정으로 아래를 한 번 실행한다. `GITHUB_REPOSITORY`를 실제 `owner/repo`로 바꾼다.

```bash
export GITHUB_REPOSITORY=Helloworld0822/portfolio-platform
export GCP_DEPLOY_SERVICE_ACCOUNT="portfolio-deploy@${GCP_PROJECT_ID}.iam.gserviceaccount.com"
project_number="$(gcloud projects describe "$GCP_PROJECT_ID" --format='value(projectNumber)')"
gcloud iam service-accounts create portfolio-deploy
gcloud projects add-iam-policy-binding "$GCP_PROJECT_ID" \
  --member="serviceAccount:${GCP_DEPLOY_SERVICE_ACCOUNT}" --role=roles/run.admin
gcloud projects add-iam-policy-binding "$GCP_PROJECT_ID" \
  --member="serviceAccount:${GCP_DEPLOY_SERVICE_ACCOUNT}" --role=roles/compute.viewer
gcloud projects add-iam-policy-binding "$GCP_PROJECT_ID" \
  --member="serviceAccount:${GCP_DEPLOY_SERVICE_ACCOUNT}" --role=roles/serviceusage.serviceUsageConsumer
gcloud iam service-accounts add-iam-policy-binding "$CLOUD_RUN_SERVICE_ACCOUNT" \
  --member="serviceAccount:${GCP_DEPLOY_SERVICE_ACCOUNT}" --role=roles/iam.serviceAccountUser
gcloud artifacts repositories add-iam-policy-binding "$ARTIFACT_REGISTRY_REPOSITORY" \
  --location="$GCP_REGION" --member="serviceAccount:${GCP_DEPLOY_SERVICE_ACCOUNT}" \
  --role=roles/artifactregistry.writer
gcloud iam workload-identity-pools create github --location=global
gcloud iam workload-identity-pools providers create-oidc github \
  --location=global --workload-identity-pool=github \
  --issuer-uri=https://token.actions.githubusercontent.com \
  --attribute-mapping='google.subject=assertion.sub,attribute.repository=assertion.repository' \
  --attribute-condition="assertion.repository == '${GITHUB_REPOSITORY}' && assertion.ref == 'refs/heads/main'"
gcloud iam service-accounts add-iam-policy-binding "$GCP_DEPLOY_SERVICE_ACCOUNT" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/${project_number}/locations/global/workloadIdentityPools/github/attribute.repository/${GITHUB_REPOSITORY}"
printf 'GCP_WORKLOAD_IDENTITY_PROVIDER=projects/%s/locations/global/workloadIdentityPools/github/providers/github\n' "$project_number"
```

GitHub → Settings → Secrets and variables → Actions → **Variables**에 등록한다.
애플리케이션 시크릿은 GitHub에 등록하지 않고 Secret Manager에만 둔다.

| 변수 | 값 |
| --- | --- |
| `GCP_PROJECT_ID` | 선택, 기본 `portfolio-514800` |
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | 위 명령이 출력한 provider 경로 |
| `GCP_DEPLOY_SERVICE_ACCOUNT` | `portfolio-deploy@PROJECT_ID.iam.gserviceaccount.com` |
| `ALLOYDB_INSTANCE` | `projects/1024499736581/locations/asia-northeast1/clusters/portfolio-express/instances/portfolio-primary` |
| `UPLOADS_BUCKET` | 업로드 버킷 이름 (`gs://` 제외) |
| `FRONTEND_URL` | OAuth 후 이동할 HTTPS 프론트엔드 URL |
| `BACKEND_BASE_URL` | OAuth 콜백을 받을 HTTPS origin |
| `CORS_ALLOWED_ORIGINS` | portfolio/blog HTTPS origin을 콤마로 연결 |
| `GCP_REGION` | 선택, 기본 `asia-northeast3` |
| `CLOUD_RUN_SERVICE` / `ARTIFACT_REGISTRY_REPOSITORY` | 선택, 기본 `portfolio-platform` |
| `CLOUD_RUN_SERVICE_ACCOUNT` | 선택, 기본 `portfolio-runtime@PROJECT_ID.iam.gserviceaccount.com` |
| `ADMIN_GITHUB_USERNAME` / `VITE_ADSENSE_CLIENT_ID` | 선택, 관리자 계정 / AdSense ID |

## 5. 도메인 전환과 확인

기존 portfolio/blog 도메인과 루트 도메인은 글로벌 외부 Application Load Balancer의
예약 IPv4 주소 `portfolio-public-ip`로 연결한다. `portfolio-serverless-neg`가 서울 리전의
Cloud Run 서비스를 가리키고 `portfolio-backend`가 이 NEG를 사용한다.
백엔드 서비스의 custom request header는 `X-Portfolio-Client-IP:{client_ip_address}`로
설정한다. nginx가 이 값을 방문자 IP로 사용하므로 Cloud Run ingress는 반드시
`internal-and-cloud-load-balancing`으로 유지한다. 로드 밸런서는 클라이언트가 보낸
같은 이름의 헤더를 덮어쓴다. 임의 `X-Forwarded-For`나 `CF-Connecting-IP`는 신뢰하지 않는다.

Certificate Manager의 `portfolio-domain-authorization`이 제공하는 DNS CNAME을
Cloudflare에 DNS-only로 등록하고 인증서 `portfolio-domains`가 ACTIVE가 될 때까지 기다린다.
인증서는 루트와 `*.helloworld0822.xyz`를 포함하며 `portfolio-certmap`을 통해 HTTPS 프록시에
연결한다. 이 CNAME은 자동 갱신에 필요하므로 유지한다. HTTPS 프록시와 HTTP→HTTPS
리다이렉트를 준비하고, `curl --resolve HOST:443:IP https://HOST/`로 전환 전에 확인한다.

검증이 끝난 뒤 기존 Tunnel CNAME을 로드 밸런서 IP의 A 레코드로 바꾸고 DNS-only로 둔다.
루트 도메인의 portfolio 리다이렉트도 유지한다. 연결 방식은
[Cloud Run 커스텀 도메인 문서](https://docs.cloud.google.com/run/docs/mapping-custom-domains)를 따른다.

GitHub OAuth App의 callback URL을 `${BACKEND_BASE_URL}/api/auth/github/callback`로 맞춘다.
Cloud Run에서는 `scripts/enable-oauth.sh` 대신 Secret Manager 값을 바꾸고 재배포한다.
전환 후 두 도메인의 홈·블로그·관리자 로그인·댓글·문의·첨부파일 업로드/다운로드를 확인한다.
재배포 뒤에도 첨부파일이 열리는지 확인한 뒤 기존 Compose 서비스를 종료한다.

애플리케이션 롤백은 `gcloud run services update-traffic SERVICE --to-revisions=REVISION=100`
으로 수행한다. DB 마이그레이션과 Secret Manager 버전은 자동으로 되돌아가지 않는다.
도메인을 기존 서버로 돌릴 경우 새 DB에 생긴 글·댓글·문의와 새 업로드도 역복사해야 한다.

참고: [멀티 컨테이너](https://docs.cloud.google.com/run/docs/deploying#sidecars),
[AlloyDB Auth Proxy](https://docs.cloud.google.com/alloydb/docs/auth-proxy/connect),
[Cloud Storage 볼륨](https://docs.cloud.google.com/run/docs/configuring/services/cloud-storage-volume-mounts),
[GitHub OIDC 인증](https://github.com/google-github-actions/auth).

## 6. Express 일일 백업

Express에는 내장 백업과 PITR이 없다. `portfolio-db-backup` Cloud Run Job을
Cloud Scheduler가 매일 03:00 한국 시간에 실행한다. 덤프는 비공개 버킷에 30일 보관한다.
Job이 완료되면 백업 컨테이너와 인증 프록시가 모두 종료되므로 상시 인스턴스가 필요 없다.
2026-11-15 수동 실행과 Scheduler 실행이 모두 성공했고, 생성한 덤프를 일회용
PostgreSQL 18에 복원해 8개 테이블의 행 수와 내용 해시가 Express와 일치함을 확인했다.

```bash
export BACKUP_BUCKET="${GCP_PROJECT_ID}-db-backups"
export BACKUP_IMAGE="${GCP_REGION}-docker.pkg.dev/${GCP_PROJECT_ID}/${ARTIFACT_REGISTRY_REPOSITORY}/backup:$(date -u +%Y%m%d%H%M%S)"
gcloud storage buckets create "gs://${BACKUP_BUCKET}" --location="$ALLOYDB_REGION" \
  --uniform-bucket-level-access --public-access-prevention
gcloud storage buckets update "gs://${BACKUP_BUCKET}" \
  --lifecycle-file=deploy/cloud-run/backup-lifecycle.json
gcloud storage buckets add-iam-policy-binding "gs://${BACKUP_BUCKET}" \
  --member="serviceAccount:${CLOUD_RUN_SERVICE_ACCOUNT}" --role=roles/storage.objectCreator
gcloud auth configure-docker "${GCP_REGION}-docker.pkg.dev" --quiet
docker build --platform linux/amd64 -f deploy/cloud-run/backup.Containerfile \
  -t "$BACKUP_IMAGE" deploy/cloud-run
docker push "$BACKUP_IMAGE"
job_manifest="$(mktemp)"
envsubst '${CLOUD_RUN_SERVICE_ACCOUNT} ${ALLOYDB_INSTANCE} ${BACKUP_IMAGE} ${BACKUP_BUCKET}' \
  < deploy/cloud-run/backup-job.yaml > "$job_manifest"
gcloud run jobs replace "$job_manifest" --region="$ALLOYDB_REGION"
rm "$job_manifest"
gcloud run jobs add-iam-policy-binding portfolio-db-backup --region="$ALLOYDB_REGION" \
  --member="serviceAccount:${CLOUD_RUN_SERVICE_ACCOUNT}" --role=roles/run.invoker
gcloud scheduler jobs create http portfolio-db-backup --location="$ALLOYDB_REGION" \
  --schedule='0 3 * * *' --time-zone=Asia/Seoul --http-method=POST \
  --uri="https://run.googleapis.com/v2/projects/${GCP_PROJECT_ID}/locations/${ALLOYDB_REGION}/jobs/portfolio-db-backup:run" \
  --headers='Content-Type=application/json' --message-body='{}' \
  --oauth-service-account-email="$CLOUD_RUN_SERVICE_ACCOUNT" \
  --oauth-token-scope=https://www.googleapis.com/auth/cloud-platform
gcloud run jobs execute portfolio-db-backup --region="$ALLOYDB_REGION" --wait
```

이전 원본의 일반 AlloyDB는 Public IP를 제거하고 `activationPolicy=NEVER`로
컴퓨트를 정지한다. 원본 데이터 저장소와 기존 백업의 보관 요금은 남는다.
복구할 때는 새 DB에 추가된 데이터까지 복원하고, 이전 `blog` 역할의
`default_transaction_read_only`를 해제한 뒤 연결을 전환한다.

앱의 `public` 스키마를 로컬 일회용 DB에서 복원 검증할 때는 먼저 `pgcrypto`를
생성하고 다음 옵션으로 공급자 관리 확장 정의를 제외한다.

```bash
pg_restore --schema=public --no-comments --no-owner --no-acl --exit-on-error \
  --single-transaction --dbname="$DISPOSABLE_DATABASE_URL" backup.dump
```
