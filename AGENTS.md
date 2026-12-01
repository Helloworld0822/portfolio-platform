# AGENTS.md

Guidance for AI agents working in this repository.

## Project overview

Self-hosted portfolio + blog platform. React 19 + TypeScript + Vite + Tailwind 4
frontend, Rust + Actix-web 4 + bb8/tokio-postgres backend, nginx gateway,
PostgreSQL on Neon, deployed to Cloud Run behind a Cloudflare Worker. Compose serves local development. Three public hostnames share one stack:

- **helloworld0822.xyz** — root portfolio entry point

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
| `.github/workflows/deploy.yml` | keyless deployment of digest-pinned images to Cloud Run via Workload Identity Federation |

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

Vite proxies `/api` and `/uploads` to localhost:8080. Set `PORTFOLIO_API_ORIGIN` in `frontend/.env.local` for a different local API port. The homepage loads introduction and skills from `GET /api/profile` (migration 0015). The 소개 admin tab saves changes with `PUT /api/admin/profile`. Public project detail uses `GET /api/projects/{id}` and only returns published records.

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

Update all language components with `python3 scripts/update-forge-toolchain.py
--revision <compiler-ref>`; use `--source-root <parent>` for committed local
repositories. Verify with `--check` and `python3 scripts/test-forge-toolchain.py`.
The generated `toolchain/lock.json` and `toolchain/sources/` must change together.
Backend and frontend containers verify the bundle and use its generated SDK
headers. Preserve user edits in the production checkout and benchmark only
uniquely labeled disposable resources.

## Deployment

The production service is `portfolio-platform` in `portfolio-514800/asia-northeast3`. The production nginx image uses `nginx/cloud-run.conf` and forwards API and upload requests to the selected API container on 127.0.0.1:8081. The API uses the Neon Secret Manager reference and mounts its existing GCS bucket at `/app/uploads`.

Three exact Cloudflare Worker Routes cover the apex, portfolio and blog hosts. Their proxied A records point at the placeholder 192.0.2.1. The Worker authenticates to the fixed Cloud Run origin using a Google ID token. Cloud Run enforces invoker IAM. nginx trusts the `X-Portfolio-Client-IP` header replaced by the authenticated Worker. See `ops/edge/README.md` for deployment and temporary staging.

A successful main push through CI triggers `.github/workflows/deploy.yml`. It checks out the tested SHA, builds changed image inputs, then deploys both selected digests in one revision. The public health probe rolls traffic back if needed. Changes under `ops/backup` also release a new image to the `portfolio-db-backup` Cloud Run job in Tokyo. A manual dispatch targets the current main commit. See [Forge Cloud Run rollout](docs/forge-cloud-run.md) for the staged API-only opt-in, exact digest gate and rollback. GitHub authenticates via a repo- and workflow-restricted Workload Identity Federation principal. Keep production credentials in Secret Manager.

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
  (png/jpg/jpeg/gif/webp/svg/pdf/ppt/pptx, 20MB cap) → `/uploads/{uuid}.{ext}`,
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
  Optional `icon_url` from `migrations/0014_timeline_icons.sql` accepts uploaded
  image paths; the admin editor uploads, previews, and removes career logos.
- Project attachments use the first image as the public card cover; the detail
  page shows full images and links to originals. Career and skills share two
  columns from 1024px, with vertically stacked skill categories and items.
- Project and post editors support AI image generation through the admin-only
  `POST /api/admin/images/generate` route. Bundled illustrations also work
  without an image provider key.
- DB columns added by `migrations/0007_*`: `repo_languages JSONB`,
  `repo_private BOOLEAN`, `attachments JSONB`.
### Forge frontend

`frontend-forge/src` contains the Forge browser application. Build through
frontend-forge/scripts/build.mjs, using the pinned JavaScript compiler and browser
Git submodule. Run Playwright against a disposable API; never create fixtures in
the production database. Performance scripts target explicitly named test
containers and record raw measurements under docs/.
