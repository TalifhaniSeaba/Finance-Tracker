# Software Architecture Specification

**System:** Finance Tracker  
**Document version:** 1.0  
**Baseline date:** 25 December 2026

## 1. Purpose

This specification describes the architecture present in the Finance Tracker repository. It documents runtime components, responsibilities, interfaces, data ownership, key flows, security controls, and the supplied local deployment topology.

## 2. Architecture overview

Finance Tracker is a layered client/server web application with a modular monolith backend. The Next.js frontend and Express API run as separate application processes; finance domains are modules hosted together by one backend application. Supabase provides identity, PostgreSQL persistence, and object storage. Redis supports cache and rate-limit functions. Banklink and Gemini are external integrations. The diagram is a C4 container view.

![Finance Tracker system architecture](assets/architecture.svg)

The overall deployment has presentation, application, and managed data/service responsibilities. The backend's route, controller, middleware, and domain-service layers share one process; they are not independently deployed microservices.

## 3. Architecture drivers

- Keep personal finance data scoped to its authenticated owner.
- Accept account activity through Banklink and CSV/PDF statement imports.
- Keep provider credentials and privileged database operations on the backend.
- Provide analytics, budgeting, savings-goal, and administrative workflows through domain-specific API routes.
- Make local frontend, API, and Redis services runnable through Docker Compose.

## 4. Components

| Component | Technology and location | Responsibility |
|---|---|---|
| Web frontend | Next.js 16, React 19; `frontend/` | Browser pages, forms, charts, API client, Supabase session client, and Socket.IO client |
| API server | Express 5, TypeScript; `backend/index.ts` | CORS, API rate limiting, JSON request limits, route mounting, error handling, HTTP server, and Socket.IO initialization |
| Authentication middleware | `backend/middleware/authenticate.ts` | Access token validation, authenticated user context, and administrator checks |
| Route and controller modules | `backend/Routes/`, `backend/controllers/` | HTTP endpoint definitions and request orchestration for application domains |
| Domain services | `backend/services/` | Analytics, statement parsing, transaction classification, budgets, savings goals, caching, and audit logging |
| Realtime service | `backend/src/socket/` | Authenticated Socket.IO connections and user-targeted event delivery |
| Identity service | Supabase Auth | User authentication, sessions, password reset, and admin identity operations |
| Relational database | Supabase PostgreSQL; `supabase/migrations/` | Finance, analytics, and administrator records; indexes, constraints, RLS, triggers, and functions |
| Object storage | Supabase Storage | Private statement-file objects |
| Cache and rate limits | Redis | Redis-backed application cache and distributed rate-limit state |
| Bank connection provider | Banklink | Link requests and signed asynchronous webhook events |
| AI provider | Google Gemini | Optional analytics insight and report content |

## 5. Interface design

### 5.1 HTTP API

| Base path | Domain |
|---|---|
| `/api/auth` | Registration, login/logout, current user, profile updates |
| `/api/accounts` | Account records, transactions, statement upload, Banklink connection start |
| `/api/analytics` | Analytics, AI insights, anomaly dismissal, PDF export |
| `/api/budgets` | Monthly budget retrieval and updates, allocation, forecast, simulation, suggestions, adjustments |
| `/api/savings-goals` | Goal and contribution operations, candidate lookup, synchronization |
| `/api/admin` | User directory, audit history, support notes, account status, session revocation, password reset, status endpoint |
| `/api/webhooks/banklink` | Banklink webhook receiver |
| `/` | Backend health response |

The API uses JSON for normal requests and responses. The analytics export endpoint returns a PDF. The Banklink webhook route reads the raw request body so it can validate provider signatures.

### 5.2 Realtime interface

Socket.IO shares the backend HTTP server. The connection middleware authenticates clients. Event delivery uses user-specific rooms, and the server emits to a user's room through the shared socket module.

### 5.3 Database interface

The backend accesses Supabase through its configured clients. Its data client uses the service-role key and user-owned records are constrained with explicit owner filters. Because service-role database requests bypass RLS enforcement, the policies defined in migrations do not replace those backend ownership checks. Administrative operations use server-side privileged access guarded by administrator middleware. Migrations are stored in `supabase/migrations/`.

## 6. Data architecture

### 6.1 Entity groups

- **Identity:** Supabase Auth users and application profiles.
- **Account activity:** bank connections, bank accounts, transactions, transaction classifications, statement imports, and webhook events.
- **Planning:** budgets, budget envelopes, savings goals, and goal contributions.
- **Analytics:** AI analytics reports, anomalies, and dismissed anomaly records.
- **Administration:** audit logs, support notes, and user access controls.

### 6.2 Persistence characteristics

- Monetary values use PostgreSQL numeric types.
- User-owned finance rows include user identity references.
- Foreign keys, check constraints, and unique indexes enforce ownership relationships, valid statuses/values, and duplicate handling.
- Indexes support transaction lookup by user/account/date and lookups for imports, anomalies, and administrative records.
- Migrations define RLS ownership policies for user-facing tables. Backend service-role queries apply explicit owner filters because service-role requests bypass RLS enforcement.
- Statement objects are stored in a private bucket with storage access policies.
- Administrative audit records have an append-only database trigger.

## 7. Runtime flows

### 7.1 Authenticated API request

1. The frontend sends an access token with a protected API request.
2. Authentication middleware validates the token and attaches the authenticated user to the request.
3. Route middleware and controllers validate parameters and request bodies and apply route authorization.
4. Domain services query or update Supabase records using user ownership filters.
5. The API returns the operation result or a sanitized error response.

### 7.2 Statement import

1. The frontend posts the file name and base64 file content to `/api/accounts/:accountId/statements`.
2. The backend checks account ownership, file size, content encoding, and supported type.
3. The file is stored in the private statement bucket and an import record is created.
4. The parser extracts supported transaction rows; classification and fingerprint logic prepare the transaction records.
5. Transactions are inserted/upserted with duplicate handling, and account/import metadata is updated.
6. The API returns the import result and counts.

### 7.3 Banklink account connection

1. The frontend requests a link for a user-owned account at `/api/accounts/:accountId/banklink/start`.
2. The backend checks the account's source and supported bank mapping, creates a provider link request, and persists connection metadata.
3. Banklink sends a webhook to `/api/webhooks/banklink`.
4. The backend verifies the signature and delivery ID, then normalizes and processes provider account/transaction data.

### 7.4 Analytics and AI insights

1. The frontend requests owner-scoped analytics and optional AI insights.
2. Analytics services aggregate account and transaction information and identify supported anomalies.
3. For AI insight requests, the backend sends analytics context to Gemini using backend configuration.
4. Analytics export generates a PDF on the backend.

### 7.5 Realtime event delivery

1. The frontend opens an authenticated Socket.IO connection.
2. The backend associates the socket with the authenticated user's room.
3. Backend code emits events to that user's room through the socket service.

## 8. Security architecture

- The browser is an untrusted client; protected operations are authorized by backend middleware and scoped data access.
- CORS uses configured frontend origins.
- General and specialized rate limiters protect API, authentication, upload, bank sync, and AI routes.
- Request bodies, budgets, and uploaded statement files are validated; backend request size is bounded.
- The Banklink webhook handler verifies signatures over the raw body and checks delivery identifiers.
- Backend reads and writes use the service-role Supabase client with explicit owner scoping; RLS is configured in the database migrations for user-facing tables.
- Supabase service-role credentials and provider secrets are backend runtime configuration, not frontend settings.
- Statement storage is private and governed by Supabase Storage policies.
- Administrative routes require the administrator role and an authenticated MFA (`aal2`) claim; administrative audit records are append-only.
- The API error handler returns controlled error messages rather than raw internal exceptions.

## 9. Deployment architecture

`docker-compose.yml` defines three local services:

| Service | Runtime configuration |
|---|---|
| `redis` | Redis 7 Alpine, password authentication, 128 MiB memory cap, `allkeys-lru` eviction, and health check |
| `backend` | Built from `backend/Dockerfile`, exposes port 5000 by default, waits for Redis health, and has an HTTP health check |
| `frontend` | Built from `frontend/Dockerfile`, exposes port 3000 by default, receives public API/Supabase build configuration, and waits for backend health |

Supabase, Banklink, and Gemini are external services configured through environment values. The Compose topology is for local/container runtime; it does not run those external services locally.

## 10. Operational characteristics

- The backend root endpoint returns a health response used by the container health check.
- Docker Compose checks Redis readiness before starting the backend and backend readiness before starting the frontend.
- API rate-limit middleware and Redis-backed cache services are part of the backend codebase.
- Statement imports and Banklink deliveries record statuses/identifiers in PostgreSQL.
- Backend logging records operational failures, while API responses use sanitized error messages.

## 11. Architecture decisions

| Decision | Repository evidence and effect |
|---|---|
| Next.js frontend and separate Express API | `frontend/` and `backend/` have separate packages and Docker builds; browser presentation and server operations have separate runtimes. |
| Supabase identity, database, and storage | Backend and frontend clients use Supabase; SQL migrations define data and policies. |
| Provider integrations run from backend | Banklink and Gemini configuration is consumed by backend routes/services, keeping provider calls out of browser code. |
| Banklink and statement-based account sources | Account records identify their source; backend exposes link-start and statement-import flows. |
| Redis-backed cache and rate limits | Redis service is present in Compose and backend cache/rate-limit modules consume Redis configuration. |
| Socket.IO on the API server | `backend/index.ts` creates one HTTP server and initializes Socket.IO on it. |
