# AGENTS.md

Guidance for AI agents working in this repository.

## Project overview

Self-hosted portfolio + blog platform. React 19 + TypeScript + Vite + Tailwind 4
frontend, Rust + Actix-web 4 + bb8/tokio-postgres backend, nginx gateway,
PostgreSQL 16 locally. Production uses GCP Cloud Run (project `portfolio-514800`),
with nginx ingress, API and AlloyDB Auth Proxy sidecars, AlloyDB Express
PostgreSQL 18 in Tokyo and a Cloud Storage uploads mount.
Compose remains available for local development and retains the stopped legacy
data volumes. Production cut over to Cloud Run on 2026-11-15. The root and two
public hostnames share one stack:

- **helloworld0822.xyz** — redirects to the portfolio host
- **portfolio.helloworld0822.xyz** — `GET /`: portfolio home sections
- **blog.helloworld0822.xyz** — `GET /blog*`: blog list + posts

Host detection lives in `frontend/src/lib/site.ts` (`isBlogHost` /
`isPortfolioHost`); on the portfolio host, `/blog*` routes redirect to the blog
host.

## Layout

| Path | What |
| --- | --- |
| `backend-forge/` | Forge migration server; pinned compiler and independent PostgreSQL/web Git modules; see `backend-forge/README.md` |
| `docker-compose.forge.yml` | Opt-in Forge API override; default deployment remains Rust |
| `backend/` | Rust API (`portfolio-blog-api`), migrations in `backend/migrations/` |
| `frontend/` | React app (Vite dev server, `npm run dev`; built by `nginx/Containerfile` in prod, no standalone Containerfile) |
| `nginx/` | Builds the frontend and serves it directly; `nginx.conf` proxies `/api/` and `/uploads/` → api, everything else is the static SPA |
| `docker-compose.yml` | nginx (build+serve frontend) + api + postgres |
| `.env` (not committed) | Secrets + runtime config; `.env.example` is the template |
| `.github/workflows/ci.yml` | fmt/clippy/test + npm lint/build + compose validation |
| `deploy/cloud-run/service.yaml` | Cloud Run template (nginx 8080 + API 8081 + AlloyDB Auth Proxy 5432), Cloud Storage uploads |
| `deploy/cloud-run/backup-job.yaml` | Daily serverless PostgreSQL 18 backup job; image built from `backup.Containerfile` and `backup.sh` |
| `scripts/deploy-cloud-run.sh` | Build amd64 images, push to Artifact Registry, render/deploy Cloud Run and check health |
| `docs/cloud-run.md` | GCP provisioning, secrets/OIDC, data migration and domain cutover |
| `.github/workflows/deploy.yml` | Cloud Run deploy using GitHub OIDC after a successful main push CI |

## Local development

Backend (Postgres-only via Compose):

```bash
docker compose up -d postgres
cd backend
export DATABASE_URL=postgres://blog:blog@localhost:5432/portfolio_blog
export JWT_SECRET=dev-secret GITHUB_CLIENT_ID=x GITHUB_CLIENT_SECRET=x \
       ADMIN_GITHUB_USERNAME=Helloworld0822 \
       FRONTEND_URL=http://localhost:5173/ BACKEND_BASE_URL=http://localhost:8080
cargo run   # http://localhost:8080
```

Frontend:

```bash
cd frontend
npm install
npm run dev   # http://localhost:5173
```

Migrations auto-apply on backend startup (`backend/migrations/`).

## Testing

Backend:

```bash
cd backend
cargo test --lib                 # no DB needed
# integration tests each create a throwaway test_<uuid> DB; needs Postgres up
export DATABASE_URL=postgres://blog:blog@localhost:5432/portfolio_blog
cargo test
cargo clippy --all-targets -- -D warnings
```

Frontend:

```bash
cd frontend
npm run lint
npm run build
```

Forge migration:

```sh
GIT_MASTER=1 git submodule update --init --recursive
sh backend-forge/scripts/test-integration.sh
```

The Forge suite creates disposable containers, a tmpfs test DB and mock GitHub;
it never reads `.env` or touches production. `.github/workflows/forge.yml` runs
this suite separately. `backend-forge/toolchain` pins the required compiler ABI.
Do not deploy the Forge override without staging/rollout review.

## Deployment

The default deployment workflow targets Cloud Run in `portfolio-514800`, region
`asia-northeast3`. Follow `docs/cloud-run.md` for provisioning and cutover.
Application secrets come from Secret Manager; never bake `.env` or GitHub OIDC
credential files into images. The script does not source `.env`.
Public domains use the global external Application Load Balancer at reserved
address `portfolio-public-ip`. Its `portfolio-backend` overwrites
`X-Portfolio-Client-IP` with `{client_ip_address}`. Keep Cloud Run ingress set to
`internal-and-cloud-load-balancing` so public callers cannot forge that header.
AlloyDB connections use the loopback Auth Proxy with IAM and mTLS; direct public
database connections require connectors. Preserve the existing JWT/OAuth secrets
and GitHub token when migrating. Keep max instances at 1 until bans/rate limits are shared across instances.
Min instances 0 and request-based CPU allow idle scale-down. The proxy uses lazy
refresh because CPU is throttled between requests. Background metadata refresh
is best-effort while CPU is allocated; do not raise the minimum to preserve it.
Production AlloyDB Express is `portfolio-express/portfolio-primary` in
`asia-northeast1`, with canonical proxy URI project number `1024499736581`.
Express has no managed backups/PITR. Cloud Run job `portfolio-db-backup` runs
daily at 03:00 Asia/Seoul via Cloud Scheduler, retaining private dumps for 30 days
in `portfolio-514800-db-backups`. Validate restores only in disposable databases.
Migrations use a transaction advisory lock to serialize concurrent startups.
Only use disposable databases/buckets for validation; never migrate production
data or switch DNS as part of a code-only change.

The remote legacy SSH Deploy workflow is disabled. Keep it disabled until the
Cloud Run workflow changes are committed and GitHub OIDC is configured; otherwise
a main push can reset this checkout and restart the retired Compose stack.

### Retired Compose host

The former production host is this development machine (x86_64 Ubuntu, hostname
`helloworld0822`). Its nginx, API and PostgreSQL Compose containers were stopped
on 2026-11-15, retaining the database and uploads volumes. The main checkout is
`/home/helloworld0822/coding/portfolio-platform`; the sibling
`portfolio-platform-{permit,steelhead}` directories are git worktrees.
The former SSH workflow has been replaced. Manual Compose deployment remains
available with `GIT_MASTER=1 git pull --ff-only origin main` followed by
`docker compose up -d --build`. Key gotchas for the existing host:

1. Images are built locally as `portfolio-platform-{nginx,api}:latest` (the
   frontend is built into the nginx image; there's no separate frontend
   image or container).
2. After rebuilding api, nginx can serve stale upstream DNS → 502.
   Fix: `docker compose up -d --force-recreate nginx`.
3. The `.xyz` domains now use DNS-only A records to `34.49.1.79`.
   `~/.cloudflared/portfolio-platform-config.yml` forwards legacy site routes to
   that HTTPS load balancer and still serves unrelated `omniroute` on port 20128;
   do not stop the shared tunnel to retire the portfolio app.
   `/etc/cloudflared/config.yml` exposes
   sshd as `ssh.helloworld0822.site`. Plain TCP to that hostname does NOT
   reach sshd — the deploy workflow connects via a
   `cloudflared access ssh --hostname %h` ProxyCommand.
4. The former SSH deploy used repo secrets `DEPLOY_HOST` / `DEPLOY_USER` / `DEPLOY_SSH_KEY`
   (+ optional `DEPLOY_KNOWN_HOSTS`) and the variable `DEPLOY_PATH`; the key
   pair's public half is in `~/.ssh/authorized_keys`.
5. The former deploy ran `git reset --hard origin/main` in the main checkout.
   Cloud Run deployment builds a checked-out CI commit and does not reset this host.
6. Uploaded files persist in an `uploads-data` volume mounted at
   `/app/uploads` — container recreation does not lose them.
7. OAuth creds and secrets live only in the server `.env`; never commit `.env`.

## Rules / conventions

- **Never commit `.env`** — secrets (JWT, OAuth, tunnel) are server-side only.
- Comment/docstring hook active in this repo: for every newly added comment,
  (1) keep pre-existing comments, (2) keep BDD/Gherkin in tests, (3) keep
  comments required for security/complex logic, (4) otherwise remove the new
  comment and justify.
- `erl_crash.dump` at repo root is an untracked artifact — do not commit it.
- Every git command MUST be prefixed `GIT_MASTER=1` (git-master skill hooks).
  Commit style: PLAIN, English messages, multiple logical commits.
- Repo has no `AGENTS.md` example to copy; keep this file current when layout
  or workflows change.
- Backend: `AppError` (thiserror) is the error enum; add `From` impls (io →
  `anyhow::Error` → `Internal`) rather than widening `AppError` itself.
- Cargo deps live in `backend/Cargo.toml`; new crates need a CI-clean
  `cargo build` + `cargo fmt` + `cargo clippy`.
- Frontend styles are Tailwind 4 (`@theme` tokens in `src/index.css`); no
  tailwind.config file.

## Repo metadata enrichment, uploads & admin extras (recent features)

- `backend/src/github_repo.rs`: `fetch_repo_meta()` best-effort calls the GitHub
  API (languages + `private`) for a project's `url`. Uses
  `GITHUB_TOKEN` when set; never fails the request — falls back to defaults.
  `fetch_user_repos()` lists the admin's repos (org-owned included) for the
  project importer; `github_client()` builds the shared reqwest client with the
  GitHub-mandated User-Agent.
- `backend/src/project_sync.rs`: refreshes project GitHub metadata at API startup
  and hourly, including account aggregates; failed fetches preserve stored values.
  Integration tests use mock GitHub responses and a disposable PostgreSQL database.
- `backend/src/routes/uploads.rs`: `POST /api/admin/uploads` multipart upload
  (png/jpg/jpeg/gif/webp/svg/pdf, 20MB cap) → `/uploads/{uuid}.{ext}`,
  served by actix-files. Requires admin JWT.
- `backend/src/bans.rs`: abuse controls. IP bans and blocked GitHub logins live
  in Postgres (`banned_ips`, `blocked_users` via `migrations/0010_bans.sql`) with
  an in-memory snapshot for the per-request check. `BanGuard` middleware rejects
  every request from a banned IP with 403; requests carrying a valid admin JWT
  deliberately bypass it so the owner can always reach `/api/admin/bans` and lift
  a ban. Repeated rate-limit violations (10 in 10 minutes) auto-ban an IP for an
  hour. `backend/src/client_ip.rs` holds the shared trusted-proxy client-IP
  resolution and the `is_bannable` guard that keeps private/loopback ranges
  unbannable. Admin UI: the 차단 tab (`frontend/src/components/admin/BansManager.tsx`).
  Handlers that rate-limit (create_contact_message, create_comment) need
  `web::Data<BanStore>` in app data, so test `build_app` helpers must register it.
- `backend/src/routes/timeline.rs`: timeline ("경력") CRUD +
  `POST /api/admin/timeline/reorder` (full `ids` list in desired order).
  Seeded by `migrations/0008_timeline.sql`.
- DB columns added by `migrations/0007_*`: `repo_languages JSONB`,
  `repo_private BOOLEAN`, `attachments JSONB`.
### Forge frontend

`frontend-forge/src` contains the Forge browser application. Build through
frontend-forge/scripts/build.mjs, using the pinned JavaScript compiler and browser
Git submodule. Run Playwright against a disposable API; never create fixtures in
the production database. Performance scripts target explicitly named test
containers and record raw measurements under docs/.
