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
| `DATABASE_URL` | Yes | `postgresql+psycopg://...` | SQLAlchemy connection URI |
| `JWT_SECRET` | Yes | — | Long random HMAC key (`openssl rand -hex 32`) |
| `COOKIE_SECURE` | Prod=`true` | `false` | Set `true` behind HTTPS termination |
| `DEFAULT_CURRENCY` | No | `EGP` | Currency code displayed on UI & receipts |
| `BILLING_ROUNDING_MINUTES` | No | `1` | Time billing rounding step (`1`, `5`, `15`) |
| `SEED_DEMO_DATA` | No | `true` | Set `false` in production after initial seed |
| `DEFAULT_OWNER_USERNAME` | No | `owner` | Initial owner username created on seed |
| `DEFAULT_OWNER_PASSWORD` | No | `owner123` | Initial owner password (change immediately!) |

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
