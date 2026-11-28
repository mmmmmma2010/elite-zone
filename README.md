# PS-Cafe-Pro

**Arabic-First (RTL) Gaming Lounge, PlayStation Café & Cafeteria POS Management System**  
*Built to eliminate revenue leakage ("قفل حنفية الخسارة") through server-authoritative timers, segmented Single/Multi/Match billing, per-device QR code self-ordering linked to live session receipts, idempotent cafeteria orders, recipe-based COGS inventory, blind cashier shift closing, and an immutable audit log.*

---

## Documentation

Full product and engineering documentation lives in [`docs/`](docs/):
- [**Product Requirements Document (PRD)**](docs/PRD.md) — Problem statement, personas, functional requirements, and acceptance criteria.
- [**Entity-Relationship Diagram & Data Dictionary (ERD)**](docs/ERD.md) — Mermaid ERD, 17 tables, constraints, and financial invariants.
- [**System Architecture & Design**](docs/ARCHITECTURE.md) — Component diagram, sequence diagrams, billing formulas, RBAC matrix, and WebSocket protocol.
- [**REST & WebSocket API Reference**](docs/API.md) — Endpoints, roles, headers (`Idempotency-Key`), and error envelopes.
- [**Deployment & Operations Guide**](docs/DEPLOYMENT.md) — Docker Compose, Railway/Render hosting, backups, and CI pipeline.

---

## Quick Start (Docker Compose)

1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
2. Build and launch PostgreSQL 16 + FastAPI + React RTL UI:
   ```bash
   docker compose up -d --build
   ```
3. Open the app in your browser:
   - **Web App:** `http://localhost:8000/`
   - **Guest QR Ordering (per device):** `http://localhost:8000/order/<qr_token>` (printable SVG QR stickers are available on every device card and in Settings)
   - **API Health:** `http://localhost:8000/api/v1/health`
   - **OpenAPI Docs:** `http://localhost:8000/docs`

### Demo Accounts (Seeded Automatically when `SEED_DEMO_DATA=true`)

| Role | Username | Password | Capabilities |
|---|---|---|---|
| **Owner** (`صاحب المكان`) | `owner` | `owner123` | Full access, P&L reports, devices/rates, staff management, voids, discounts |
| **Manager** (`مشرف`) | `manager` | `manager123` | Operations, inventory/recipes, voids, discounts, shift inspection |
| **Cashier** (`كاشير`) | `cashier` | `cashier123` | Open shift, sessions, POS orders, expenses, **blind** shift close |

---

## Running Tests & Linters

### Backend (`pytest` + `ruff`)
```bash
cd backend
pip install -r requirements.txt
ruff check app tests
pytest -v
```

### Frontend (`tsc` + `vitest` + `vite build`)
```bash
cd frontend
npm install
npx tsc --noEmit
npm test
npm run build
```

---

## Environment Variables

See [`.env.example`](.env.example) for all supported variables (`DATABASE_URL`, `JWT_SECRET`, `DEFAULT_CURRENCY`, `BILLING_ROUNDING_MINUTES`, `SEED_DEMO_DATA`).
