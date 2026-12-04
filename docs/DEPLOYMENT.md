# Deployment & Operations Guide — PS-Cafe-Pro

---

## 1. Environments

| Environment | Purpose | Database | How It Runs |
|---|---|---|---|
| **Local / Café LAN** | Single café counter PC or local network server (works without internet) | PostgreSQL 16 in Docker | `docker compose up -d --build` |
| **Cloud Production** | Remote access for owners across devices | Managed PostgreSQL 16 (Railway / Render) | Multi-stage `Dockerfile` |
| **Test Suite** | Fast automated CI verification | Isolated SQLite (per-test DB) | `pytest` & `vitest run` |

---

## 2. Quick Start with Docker Compose (Recommended)

1. Copy the environment template:
   ```bash
   cp .env.example .env
   ```
   *(Update `JWT_SECRET` and `DEFAULT_OWNER_PASSWORD` before using in production.)*

2. Build and start PostgreSQL + PS-Cafe-Pro:
   ```bash
   docker compose up -d --build
   ```

3. Verify health and access the app:
   - Health check: `curl http://localhost:8000/api/v1/health`
   - Web UI (Arabic RTL): `http://localhost:8000/`

On startup, the container automatically runs `alembic upgrade head` and (if `SEED_DEMO_DATA=true` and the database is empty) seeds demo roles, 8 gaming stations, café menu items, recipes, and sample customers.

---

## 3. Cloud Deployment (Railway / Render)

1. Provision a **PostgreSQL 16** database service.
2. Deploy the repository root using the included multi-stage `Dockerfile`:
   - Stage 1 compiles the React TypeScript frontend (`frontend/dist`).
   - Stage 2 installs FastAPI + Uvicorn + Alembic and serves both `/api/v1/*`, `/ws/floor`, and the compiled frontend static bundle on port `8000` (or `$PORT`).
3. Configure environment variables:

| Variable | Required | Default | Description |
|---|---|---|---|
| `DATABASE_URL` | Yes | `postgresql+psycopg://...` | SQLAlchemy URI (`postgresql://` & `postgres://` auto-normalized) |
| `JWT_SECRET` | Yes | — | Long random HMAC key (`openssl rand -hex 32`) |
| `COOKIE_SECURE` | Prod=`true` | `false` | Set `true` behind HTTPS termination |
| `DEFAULT_CURRENCY` | No | `EGP` | Currency code displayed on UI & receipts |
| `BILLING_ROUNDING_MINUTES` | No | `1` | Time billing rounding step (`1`, `5`, `15`) |
| `SEED_DEMO_DATA` | No | `true` | Set `false` in production after initial seed |
| `DEFAULT_OWNER_USERNAME` | No | `owner` | Initial owner username created on seed |
| `DEFAULT_OWNER_PASSWORD` | Prod=Yes | `owner123` | Initial owner password (change immediately!) |
| `APP_ENV` | No | `development` (`production` in the Docker image) | In `production`, all well-known demo passwords (`owner123`, `manager123`, `cashier123`, `superadmin123`, `ChangeMe123!`) are rejected at login, and the frontend never shows demo quick-login buttons |
| `SUPERADMIN_USERNAME` | No | `superadmin` | Platform super-admin username created on seed |
| `SUPERADMIN_PASSWORD` | Prod=Yes | `superadmin123` | Platform super-admin password |
| `DEMO_MANAGER_PASSWORD` / `DEMO_CASHIER_PASSWORD` | No | `manager123` / `cashier123` | Passwords for the seeded manager / cashier accounts |

> [!IMPORTANT]
> On every start with `APP_ENV=production`, any seeded account still using its demo password is automatically
> rotated to the matching env password above (when it is at least 8 characters and not a demo value) or
> **disabled** otherwise, and its existing sessions are revoked. Set strong values for `DEFAULT_OWNER_PASSWORD`
> and `SUPERADMIN_PASSWORD` before deploying.

---

## 3A. Free Cloud Deployment (Render Free + Neon Free PostgreSQL)

For **\$0/month** cloud hosting with zero monthly database expiration:

1. **Create a permanently free PostgreSQL 16 database on Neon** (`neon.tech`):
   - Create a project (free tier: 0.5 GB storage, branches, scales to zero).
   - Copy the pooled/direct connection string (standard `postgresql://...?sslmode=require` works directly — `normalize_database_url` upgrades it to `postgresql+psycopg://` automatically).
2. **Deploy the web container on Render Free** (`render.com`):
   - Push this repository to GitHub/GitLab and create a **Blueprint** from `render.yaml` (or create a **Web Service** with Runtime = `Docker`, Plan = `Free`, Health Check Path = `/api/v1/health`).
   - Paste your Neon `DATABASE_URL` when prompted (`JWT_SECRET` is auto-generated and `COOKIE_SECURE` defaults to `"true"`).
3. **Post-Seed Production Hardening** (immediately after the first boot finishes):
   - Sign in as the seeded owner and change the owner password via **Settings → Change Password** (or delete/disable unused demo accounts).
   - Set `SEED_DEMO_DATA=false` in the Render environment dashboard so future restarts skip demo seeding.
4. *(Optional)* **Keep-Warm Pinging:** Point a free uptime monitor (such as UptimeRobot) at `HEAD /api/v1/health/live` every 5–10 minutes to reduce cold starts without keeping Neon's database compute awake unnecessarily.
   - **Portable Alternatives:** The same `Dockerfile` runs unchanged on **Koyeb Free** (`--port $PORT`), **Railway**, **Fly.io**, or **Oracle Cloud Always Free**.

### Why These Choices

- **Single-container unified origin:** FastAPI serves compiled Vite static assets (`STATIC_DIR=/app/static`), REST API (`/api/v1/*`), and WebSockets (`/ws/floor`), eliminating CORS issues, cross-site cookie blocking (`SameSite=Lax`), and needing two paid/free services.
- **Neon Free PostgreSQL over Render Free Postgres:** Render's free PostgreSQL expires after 30 days, whereas Neon's free tier does not expire and scales to zero when idle.
- **`--workers 1` + WebSockets:** Free containers typically provide 512 MB RAM and 0.1–0.5 vCPU. One Uvicorn worker fits comfortably inside 512 MB RAM and ensures `floor_ws_manager` in-memory WebSocket broadcasts reach every connected cashier/browser without requiring a paid Redis pub/sub service.
- **Serverless connection pool (`pool_size=3`, `max_overflow=3`, `pool_recycle=280`, `pool_pre_ping=True`):** Recycles connections before Neon's 5-minute idle scale-to-zero cutoff and recovers gracefully after cold wakes.
- **`--proxy-headers --forwarded-allow-ips='*'` + `GZipMiddleware`:** Ensures FastAPI reads TLS headers from the PaaS reverse proxy correctly (`COOKIE_SECURE=true`) and compresses JSON/JS/CSS responses (~70% bandwidth savings).
- **Split `/api/v1/health` and `/api/v1/health/live` (`GET` & `HEAD`):** Both accept `HEAD` so uptime monitors don't trigger `405`; `/health/live` avoids touching PostgreSQL so keep-alive pings don't burn Neon compute hours.

---

## 3B. Back4App Containers (Free, No Credit Card) + Neon Free PostgreSQL

For **\$0/month** cloud hosting with **no credit card required** on either service:

1. **Create a free Neon PostgreSQL 16 database** (`neon.tech`, GitHub/email signup):
   - Create a project and copy the PostgreSQL connection string (`postgresql://...?sslmode=require`).
2. **Create a Back4App Containers app** (`back4app.com` → **Containers** → **Create New App**, GitHub signup):
   - Connect your GitHub repository (`main` branch), **Root Directory**: `.`, **Port**: `8000`.
3. **Configure Environment Variables in Back4App** (before or during deployment):
   - `DATABASE_URL` = your Neon `postgresql://...?sslmode=require` connection string
   - `JWT_SECRET` = a long random string (`openssl rand -hex 32`)
   - `COOKIE_SECURE` = `true`
   - `DEFAULT_CURRENCY` = `EGP`
   - `BILLING_ROUNDING_MINUTES` = `1`
   - `SEED_DEMO_DATA` = `true` *(for the first boot)*
   - `DEFAULT_OWNER_USERNAME` = `owner`
   - `DEFAULT_OWNER_PASSWORD` = your strong initial password
   - `SUPERADMIN_PASSWORD` = a different strong password for the platform admin
   - *(optional)* `DEMO_MANAGER_PASSWORD`, `DEMO_CASHIER_PASSWORD` — otherwise the seeded manager/cashier accounts are disabled
4. **Verify & Harden:**
   - Open `https://<your-app>.b4a.run/api/v1/health` to confirm `{"status":"ok","database":"connected"}`.
   - Sign in at `https://<your-app>.b4a.run/` and set `SEED_DEMO_DATA=false` in Back4App once seeded.
   - **256 MB Free-Container Tuning:** `Dockerfile` sets `MALLOC_ARENA_MAX=2`, `--workers 1 --timeout-keep-alive 30`, and `NODE_OPTIONS="--max-old-space-size=384"`; `backend/requirements.txt` excludes dev/test packages (`httpx`, `pytest`, `ruff` live in `requirements-dev.txt`); Argon2id uses OWASP's 19 MiB profile (`memory_cost=19456`, `parallelism=1`) with a 3-connection serverless pool (`DB_POOL_SIZE=3`).

---

## 4. Database Migrations & Backups

### Running Migrations Manually
```bash
docker compose exec app alembic upgrade head
```

### Creating a Backup (`pg_dump`)
```bash
docker compose exec -T db pg_dump -U pscafe -Fc pscafepro > "backup_$(date +%F).dump"
```

### Restoring a Backup (`pg_restore`)
```bash
cat backup_2026-11-28.dump | docker compose exec -T db pg_restore -U pscafe -d pscafepro --clean --if-exists
```

---

## 5. CI/CD Pipeline (`.github/workflows/ci.yml`)

Every push and pull request to `main` executes:
1. **Backend Job:** `ruff check app tests` + `pytest -v`.
2. **Frontend Job:** `npm ci` + `npx tsc --noEmit` + `npm test` + `npm run build`.
3. **Docker Build Job:** Validates that the production multi-stage image builds cleanly.
