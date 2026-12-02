# NEXORA

NEXORA is an ERP designed so that **AI can eventually execute enterprise
business autonomously**. That is the destination, not the starting point.

## Staged route (no skipping)

1. **Perfect the business first** — Phase 1 is a solid, traditional ERP core
   only: permissions (RBAC), master data, inventory, purchasing, sales,
   finance. Web only. **No LLM is integrated in Phase 1.**
2. **LLM assistance** — later, large models assist with business processing
   (drafting documents, Q&A over business data, anomaly hints), with a human
   confirming before anything executes.
3. **Semi-autonomous** — AI drafts, humans approve.
4. **Autonomous within authorized limits** — low-risk actions run without
   approval; high-risk actions keep amount/scope thresholds and mandatory
   approval.

## AI-reserve interfaces (built in from day one)

Phase 1 integrates no LLM, but the architecture reserves the AI interfaces so
later integration does not require rework:

- **Actions are tools**: every business write goes through a backend service
  method with structured input/output (zod schemas in `packages/shared`).
  No business logic in the frontend, no ad-hoc SQL in controllers. Future AI
  tool definitions are generated from these schemas.
- **One permission system**: a future AI service account uses the same
  permission codes as humans (e.g. `purchase:create` vs `purchase:approve`
  are separate codes). No back doors.
- **Audit first**: `audit_logs` is wired in from the first module, recording
  the actor (human or AI service account) and before/after values.
- **Rollback-able**: document state transitions only via service methods;
  append-only ledgers (e.g. inventory transactions) are reversed with
  compensating entries, never by editing the database.
- **Idempotent writes**: write APIs accept an idempotency key, so an AI
  retry cannot create duplicate documents.
- **Approvals reserved**: an `approvals` table shape (requester / approver /
  status / linked document) is reserved in Phase 1 for human use, and reused
  later when AI initiates and humans approve.

Not in Phase 1: LLM calls, vector stores, agent runtime, natural-language
ordering.

## Layout

```
apps/
  web/        React + Vite + TypeScript + Ant Design (frontend)
  api/        NestJS (backend API, prefix /api/v1)
packages/
  shared/     Shared TypeScript types, enums and zod schemas
  config/     Shared tsconfig / eslint / prettier configuration
infra/
  docker-compose.yml   postgres + api + web (local and test server)
  Caddyfile            Reverse-proxy stub for the test server
```

Conventions: unified API response `{ code, data, message }`; pagination
`{ list, total, page, pageSize }`; every business table carries
`id (uuid) / created_at / updated_at / deleted_at / created_by`; documents
carry a generated `doc_no` and a `status` state-machine field; money is
`numeric(18,2)`, quantities `numeric(18,4)` — never floats for money.

## Run locally

Prerequisites: Node >= 20, pnpm 9 (`corepack enable` or `npm i -g pnpm@9`),
Docker (for Postgres via compose).

```bash
cp .env.example .env
pnpm install

# Option A — everything in Docker (postgres + api + web):
docker compose -f infra/docker-compose.yml up --build
# web: http://localhost:8080   api health: http://localhost:3000/api/v1/health

# Option B — run apps on the host, only Postgres in Docker:
docker compose -f infra/docker-compose.yml up -d postgres
pnpm build            # builds shared first, then api, then web
pnpm dev:api          # http://localhost:3000/api/v1/health
pnpm dev:web          # http://localhost:5173 (proxies /api to :3000)
```

The skeleton's web app shows a login placeholder page (not yet functional)
and displays the live result of calling the API health endpoint.

## Status

Initial skeleton only: workspace wiring, health endpoint, unified response
wrapper, and stub module folders for `auth` (RBAC) and `master-data`.
No real business logic, authentication, or database access is implemented
yet. Phase 1 acceptance (public link opens → initial admin can log in → a
product can be created and listed → a permission-less account is rejected by
the backend) is the target of the first real module work, not of this
skeleton.
