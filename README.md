# portfolio-platform

포트폴리오 사이트의 프론트엔드와 백엔드. 운영 배포는 GCP Cloud Run을 사용하고,
로컬 개발은 Compose로 실행한다.

```
portfolio-platform/
├─ docker-compose.yml     # nginx + api + postgres
├─ scripts/deploy-cloud-run.sh # 이미지 빌드·푸시·배포·헬스체크
├─ .env.example           # api / postgres 환경변수 템플릿
├─ nginx/                 # frontend 빌드 + 정적 서빙 + /api,/uploads 리버스 프록시
├─ frontend/              # React 19 + TypeScript + Vite + Tailwind 4 (nginx가 빌드)
└─ backend/               # Rust + Actix-web 4 + bb8-postgres + PostgreSQL 16
```

## 빠른 시작

```bash
cd portfolio-platform
cp .env.example .env      # JWT_SECRET, GITHUB_CLIENT_* 를 실제 값으로 채운다
docker compose up -d --build
```

- 사이트: <http://localhost>
- API 헬스체크: <http://localhost/api/health>
- **Swagger UI: <http://localhost/api/docs/>**
- OpenAPI 스펙: <http://localhost/api/openapi.json>

`podman compose` 도 동일하게 동작한다 (이미지 참조에 `docker.io/library/` 접두사를 붙여둠).

`HOST_HTTP_PORT` 로 호스트 포트를 바꿀 수 있다 (기본 80).

## 환경변수

`.env` 는 `api` 서비스의 `env_file` 이자 Compose 변수 치환에도 쓰인다.

| 변수 | 설명 |
| --- | --- |
| `DATABASE_URL` | 컨테이너 내부에서는 호스트가 `postgres` |
| `JWT_SECRET` | 관리자 JWT 서명 키. 반드시 긴 랜덤 문자열로 교체 |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | GitHub OAuth App 자격증명 |
| `ADMIN_GITHUB_USERNAME` | 이 GitHub 계정만 관리자로 통과 |
| `FRONTEND_URL` | OAuth 성공 후 돌아갈 프론트엔드 주소 |
| `BACKEND_BASE_URL` | OAuth `redirect_uri` 를 만들 때 쓰는 백엔드 주소 |
| `CORS_ALLOWED_ORIGINS` | 콤마로 구분된 허용 오리진 |
| `GITHUB_TOKEN` | (선택) GitHub API 토큰. 없으면 언어/비공개 메타데이터를 익명으로 조회 |
| `UPLOAD_DIR` | 업로드 파일 저장 경로 (기본 `./uploads`, compose에서 `/app/uploads` 볼륨) |
| `POSTGRES_*` | postgres 컨테이너 초기화 값 |
| `HOST_HTTP_PORT` | nginx 를 노출할 호스트 포트 |

프로젝트의 GitHub 언어 비율과 비공개 여부는 API 서버 시작 시와 이후 1시간마다
백그라운드에서 자동 갱신된다. 저장소 URL뿐 아니라 조직·계정 URL의 공개 저장소
합산 비율도 갱신하며, GitHub 조회 실패 시에는 기존 값을 유지한다.
갱신된 비율은 페이지를 다시 열거나 새로고침하면 표시된다.

GitHub OAuth App 의 Authorization callback URL 은
`{BACKEND_BASE_URL}/api/auth/github/callback` 로 등록해야 한다.

### Compose에서 GitHub OAuth 활성화

사이트가 이미 public 도메인에 떠 있다면 (예: `https://blog.helloworld0822.xyz`):

1. GitHub → Settings → Developer settings → OAuth Apps → **New OAuth App**
   - Homepage URL: `https://<your-domain>`
   - Authorization callback URL: `https://<your-domain>/api/auth/github/callback`
2. Client ID / Client Secret 을 아래 스크립트에 전달 (`.env` 갱신 + api 컨테이너 재생성):

   ```bash
   scripts/enable-oauth.sh <CLIENT_ID> <CLIENT_SECRET>
   ```

3. `https://<your-domain>/admin` 에서 **GitHub으로 로그인** 시도.

`ADMIN_GITHUB_USERNAME` 과 일치하는 GitHub 계정만 `/admin` 대시보드에 접근할 수 있고,
다른 모든 GitHub 계정은 댓글 작성용 일반 사용자로 로그인된다.

## API

공개 엔드포인트는 인증이 필요 없고, `/api/admin/*` 는 `Authorization: Bearer <JWT>` 를 요구한다.

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | `/api/health` | 헬스체크 |
| GET | `/api/posts` | 발행된 글 목록 |
| GET | `/api/posts/{id}` | 글 상세 (미발행은 404) |
| GET/POST | `/api/posts/{id}/comments` | 댓글 목록 / 작성 (작성은 로그인 필요) |
| DELETE | `/api/comments/{id}` | 댓글 삭제 (작성자 본인 또는 관리자) |
| GET | `/api/projects` | 발행된 프로젝트 목록 |
| GET | `/api/timeline` | 경력/타임라인 항목 목록 |
| POST | `/api/contact` | 문의 폼 저장 |
| GET | `/api/auth/github/login` | GitHub 로그인 시작 |
| GET | `/api/auth/github/callback` | OAuth 콜백 |
| GET/POST | `/api/admin/posts` | 전체 글 조회 / 생성 |
| PUT/DELETE | `/api/admin/posts/{id}` | 수정 / 삭제 |
| GET/POST | `/api/admin/projects` | 전체 프로젝트 조회 / 생성 |
| PUT/DELETE | `/api/admin/projects/{id}` | 수정 / 삭제 |
| GET | `/api/admin/github/repos` | GitHub 저장소 목록 (프로젝트로 가져오기용) |
| GET/POST | `/api/admin/timeline` | 경력 목록 / 생성 |
| PUT/DELETE | `/api/admin/timeline/{id}` | 경력 수정 / 삭제 |
| POST | `/api/admin/timeline/reorder` | 경력 순서 재배치 (전체 id 목록) |
| POST | `/api/admin/uploads` | 이미지/PDF/PowerPoint 업로드 (multipart `file`, 20MB 제한) |
| POST | `/api/admin/images/generate` | 프롬프트로 PNG 생성 (입력 `{"prompt":"…"}`, 성공 시 201 및 업로드 URL) |
| GET | `/uploads/{file}` | 업로드된 파일 (nginx가 api로 프록시) |
| GET | `/api/admin/contact` | 받은 문의 목록 |
| GET | `/api/admin/bans` | 차단된 IP / 사용자 목록 |
| POST | `/api/admin/bans/ips` | IP 차단 (`duration_hours` 생략 시 영구) |
| DELETE | `/api/admin/bans/ips/{ip}` | IP 차단 해제 |
| POST | `/api/admin/bans/users` | GitHub 사용자 차단 |
| DELETE | `/api/admin/bans/users/{login}` | 사용자 차단 해제 |

전체 스키마와 요청 예시는 Swagger UI(`/api/docs/`)에서 확인한다.

### 인증 흐름

1. 브라우저가 `/api/auth/github/login` 으로 이동 → GitHub 동의 화면
2. GitHub 가 `/api/auth/github/callback?code=...` 로 리다이렉트
3. 백엔드가 code → access token → 사용자 조회 후
   `ADMIN_GITHUB_USERNAME` 과 일치하는지 확인
4. 일치하면 `{FRONTEND_URL}/admin#token=<JWT>` 로,
   아니면 `{FRONTEND_URL}/?error=unauthorized` 로 리다이렉트

토큰을 쿠키가 아닌 URL 프래그먼트로 넘기는 이유는 크로스 오리진 쿠키(SameSite)
문제를 피하기 위함이다. 프래그먼트는 서버로 전송되지 않으므로 nginx·Cloudflare
액세스 로그와 Referer 헤더에 토큰이 남지 않는다. JWT 유효기간은 7일.

로그인 후 돌아갈 경로(`state`)는 같은 오리진의 일반 경로만 허용한다. `//host`
나 `@host` 같은 값은 프론트엔드 오리진을 URL 사용자정보로 바꿔 토큰을 다른
호스트로 흘릴 수 있으므로 `/` 로 대체된다.

`POST /api/contact` 는 메일을 보내지 않고 DB(`contact_messages`)에만 저장한다.
받은 문의는 `GET /api/admin/contact` 로 확인한다.

### 어뷰즈 컨트롤 (차단)

관리자 대시보드의 **차단** 탭에서 IP와 GitHub 사용자를 직접 차단/해제할 수 있다.

- **IP 차단**: 해당 IP의 모든 요청이 403으로 거부된다. VPN 등 실제 접속 IP로
  판정하므로 IP를 바꾸지 않는 한 유효하다. 사설/루프백 대역은 게이트웨이를
  잠글 수 있어 차단할 수 없다.
- **사용자 차단**: 차단된 GitHub 계정은 로그인과 댓글 작성이 막힌다. IP를
  바꿀 수 있는 상대에게는 이쪽이 확실한 수단이다.
- **자동 임시 차단**: 레이트 리밋(문의 5회/10분, 댓글 10회/10분)을 10분 안에
  10번 초과한 IP는 1시간 동안 자동 차단된다.
- 관리자 JWT를 가진 요청은 차단을 우회한다. 실수로 본인 IP가 차단돼도 대시보드에
  접근해 해제할 수 있게 하기 위한 장치다.

## 로컬 개발

프론트엔드:

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```

백엔드 (Postgres 만 컨테이너로):

```bash
docker compose up -d postgres
cd backend
export DATABASE_URL=postgres://blog:blog@localhost:5432/portfolio_blog
export JWT_SECRET=dev-secret \
       GITHUB_CLIENT_ID=... GITHUB_CLIENT_SECRET=... \
       ADMIN_GITHUB_USERNAME=Helloworld0822 \
       FRONTEND_URL=http://localhost:5173/ \
       BACKEND_BASE_URL=http://localhost:8080
cargo run          # http://localhost:8080
```

마이그레이션은 기동 시 자동 적용된다 (`backend/migrations/`).

### 테스트

```bash
cd backend
cargo test --lib                                            # DB 불필요
export DATABASE_URL=postgres://blog:blog@localhost:5432/portfolio_blog
cargo test                                                  # 통합 테스트 포함
```

통합 테스트는 각 테스트마다 임시 DB(`test_<uuid>`)를 만들고 마이그레이션을 적용한 뒤
풀을 반환하는 `tests/common::setup()` 을 쓴다. 따라서 `DATABASE_URL` 이 가리키는 서버에
DB 생성 권한이 필요하다.

```bash
cd frontend
npm run lint
npm run build
```

## CI/CD (GitHub Actions)

`.github/workflows/` 에 정의되어 있으며, main 푸시/PR 시 자동으로 실행된다.

### CI (.github/workflows/ci.yml)

`main` 브랜치 푸시와 모든 PR에서 3개 잡이 병렬 실행된다.

| 잡 | 내용 |
| --- | --- |
| `backend` | `cargo fmt --check` / `cargo clippy -- -D warnings` / `cargo test` (Postgres 16 서비스 컨테이너 포함, 통합 테스트까지) |
| `frontend` | `npm ci` → `npm run lint` → `npm run build` |
| `docker-images` | `.env.example` 복사 → `docker compose config --quiet` 검증 → 전체 이미지 빌드 |

배포는 이 CI가 `main`에서 성공한 경우에만 트리거되므로, CI가 빨간불이면 배포되지 않는다.

### CD (.github/workflows/deploy.yml)

`main` 푸시의 CI가 통과하면 GitHub Actions가 같은 커밋을 가져와 서울 Cloud Run `portfolio-platform`에 배포한다. Actions의 Deploy 화면에서 최신 `main`을 수동 재배포할 수도 있다.

- React 앱이나 nginx 설정을 바꾸면 `nginx`, Rust 코드나 마이그레이션을 바꾸면 `api` 이미지를 다시 빌드한다. 두 이미지의 소스 지문을 Artifact Registry에서 조회하며, 동일한 입력으로 생성된 이미지는 재사용한다.
- 두 이미지의 SHA-256 다이제스트를 한 Cloud Run 리비전에 함께 적용한다. 시작 프로브가 통과하면 트래픽을 옮기고, 공개 도메인의 `/api/health`와 `/api/projects` 검사 실패 시 이전 리비전으로 돌린다.
- Cloud Run의 환경 변수와 Secret Manager 참조, Neon 연결, `/app/uploads` Cloud Storage 마운트, 도메인과 인그레스 설정은 리비전 간 유지한다.
- GitHub OIDC와 Workload Identity Federation을 사용한다. `portfolio-actions/github` 공급자는 이 저장소의 `main` 배포 워크플로만 `portfolio-deploy` 서비스 계정으로 인증한다.
- `ops/backup`이 바뀌면 백업 이미지를 빌드하고 도쿄의 `portfolio-db-backup` 작업에 다이제스트를 반영한다.
- 운영 API의 Neon 연결 문자열은 `portfolio-neon-database-url`에 저장하고 TLS를 요구한다. Compose는 로컬 개발용 PostgreSQL을 사용한다.

관리자 이미지 생성을 사용하려면 로컬 Compose의 `.env`에 `OPENAI_API_KEY`를 설정한다.
Cloud Run에서는 Secret Manager에 `portfolio-openai-api-key`를 저장하고 런타임 서비스 계정에 이 시크릿의 `roles/secretmanager.secretAccessor`를 부여한 뒤, 서비스의 `api` 컨테이너에 `OPENAI_API_KEY`를 해당 시크릿 버전으로 연결한다. 이후 다이제스트 배포는 기존 시크릿 연결을 유지한다.
키가 없으면 생성 요청은 503을 반환한다. 관리자가 제출한 프롬프트는 OpenAI Images API로 전송되며 생성 요청에 사용료가 부과될 수 있다. 생성된 PNG의 업로드 URL은 공개된다.

도메인을 Cloudflare Worker로 연결하는 구성과 전환 절차는 [게이트웨이 운영 문서](ops/edge/README.md)에 있다.

## Forge migration

The Forge backend is available in [`backend-forge/`](backend-forge/README.md),
with separate PostgreSQL and HTTP/JSON modules pinned as Git submodules.
See [the migration report](docs/forge-migration.md) for tests, compatibility and
Compose rollout/rollback. Run `sh backend-forge/scripts/test-integration.sh` after
initializing submodules. The default Compose/deployment path remains Rust.

Forge 브라우저 프런트엔드: `frontend-forge/README.md`.
Rust/Forge API 측정 결과: `docs/forge-performance.md`.
