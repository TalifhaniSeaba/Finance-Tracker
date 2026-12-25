# Software Requirements Specification

**System:** Finance Tracker
**Project owner:** Talifhani Seaba
**Document version:** 1.0
**Baseline date:** 25 December 2026

## 1. Introduction

### 1.1 Purpose

This document specifies the Finance Tracker application's scope, users, interfaces, functions, data, and quality characteristics. It describes capabilities present in the repository's frontend, backend, database migrations, and container configuration.

### 1.2 Scope

Finance Tracker is a browser-based personal finance application. It supports account records, transaction ingestion through Banklink and statement files, financial analytics, monthly budgets, savings goals, and administrator account operations. Users can request PDF analytics exports and optional Gemini-generated insights.

The application presents financial information and does not initiate payments or move money between real accounts.

### 1.3 Intended audience

This document is for the project owner, developers, maintainers, and reviewers of the application.

### 1.4 Terms

- **RLS:** PostgreSQL row-level security.
- **Statement import:** CSV or PDF upload processed into transaction records.
- **Banklink webhook:** provider event delivered to the backend and checked using its signature.
- **AI insight:** narrative generated from analytics data using Google's Gemini API.

### 1.5 System references

- [Architecture overview](architecture.md)
- [Software Architecture Specification](SAS.md)
- Database migrations in `supabase/migrations/`
- Local service topology in `docker-compose.yml`

## 2. Overall description

### 2.1 Product context

The system contains a Next.js browser frontend and an Express API. Supabase provides authentication, PostgreSQL, and statement object storage. Redis supports backend cache and rate-limit functions. Banklink provides account-link requests and transaction webhooks. Gemini provides optional AI analytics content.

### 2.2 User classes

- **User:** manages personal account records, transactions, budgets, goals, and analytics.
- **Administrator:** accesses the protected administration console and account-support operations.
- **External provider:** Banklink sends signed account events; Gemini receives analytics context for insight generation.

### 2.3 Operating environment

- Browser frontend: Next.js 16, React 19, and TypeScript.
- Backend: Node.js 22 or newer, Express 5, TypeScript, and Socket.IO.
- Local container configuration: Docker Compose with frontend, backend, and Redis services.
- Hosted dependencies: Supabase, Banklink, and Google Gemini.

### 2.4 Constraints

- The browser uses public Supabase URL and anon-key configuration. Service-role and provider credentials are backend configuration.
- CSV and PDF statement uploads are limited to 10 MiB by the account upload controller.
- Statement parsing depends on supported bank layouts and readable statement content.
- AI insight generation depends on a configured Gemini key and available model.
- Account and transaction currency fields are stored; the account presentation defaults to ZAR where currency is absent.
- Banklink connection and webhook flows require provider configuration and a supported bank mapping.

## 3. External interface requirements

### 3.1 User interface

The frontend contains pages for the landing experience, login, signup, password reset, dashboard, transactions, budgets, savings goals, analytics, settings, help, and administration. Data-backed pages provide user-facing states and use the backend API and Supabase session information.

### 3.2 HTTP interface

The Express API exposes these route groups:

| Route group | Operations |
|---|---|
| `/api/auth` | Registration, login, logout, current user, and profile updates |
| `/api/accounts` | Account list/create/update/delete, account transactions, statement upload, and Banklink connection start |
| `/api/analytics` | Analytics, AI insights, anomaly dismissal, and PDF export |
| `/api/budgets` | Month list, budget retrieval and save, allocation, forecasts, simulations, suggestions, and fund adjustments |
| `/api/savings-goals` | Goal and contribution operations, transaction-link candidates, and synchronization |
| `/api/admin` | User directory, audit records, support notes, account status, session revocation, password reset, and operational status |
| `/api/webhooks/banklink` | Banklink event receiver |
| `/` | Backend health response |

Protected routes use authentication middleware. Administrative routes also use administrator authorization. API responses use JSON except generated PDF downloads.

### 3.3 Realtime interface

Socket.IO runs on the backend HTTP server. Connections are authenticated, and server events are delivered to user-specific rooms.

### 3.4 External software interfaces

- **Supabase Auth:** user authentication, session validation, and administrative identity operations.
- **Supabase PostgreSQL:** finance, analytics, and administration data.
- **Supabase Storage:** private statement-file storage.
- **Banklink:** link-request API and webhook event delivery.
- **Google Gemini:** AI insight/report generation.
- **Redis:** cache and rate-limit state.

## 4. Functional requirements

### 4.1 Authentication and profile

- **FR-01:** Users can register with email and password, log in, and log out.
- **FR-02:** The API provides current-user and profile-update operations.
- **FR-03:** Protected account, analytics, budget, savings-goal, and admin routes validate the caller's authentication.
- **FR-04:** The API restricts administration routes to users with the administrator role and an authenticated MFA (`aal2`) claim.
- **FR-05:** Administrators can initiate user password resets and revoke user sessions.

### 4.2 Accounts and transactions

- **FR-06:** Users can create, list, update, and delete their own account records.
- **FR-07:** Users can list transactions associated with an account they own.
- **FR-08:** Account records support Banklink and statement-based sources.
- **FR-09:** Users can start a Banklink connection for a supported bank.
- **FR-10:** The backend validates Banklink webhook signatures, records webhook delivery identifiers, and processes account events.
- **FR-11:** Users can upload CSV and PDF statements for an account, subject to the file-size limit and supported content formats.
- **FR-12:** The backend stores statement files privately, parses supported rows, classifies transaction data, and records import results.
- **FR-13:** Statement and provider transaction ingestion uses transaction identifiers and fingerprints to avoid duplicate records where those identifiers are available.
- **FR-14:** Transaction records expose date, description, amount, type, category, currency, and available balance information.

### 4.3 Analytics and reports

- **FR-15:** Authenticated users can retrieve analytics for their finance data and selected periods.
- **FR-16:** Analytics include income, expenses, cash flow, balances, category patterns, and savings measures derived from available transaction data.
- **FR-17:** Analytics identifies supported anomaly types, and users can dismiss anomaly records.
- **FR-18:** Users can request AI insights when Gemini configuration and service availability permit.
- **FR-19:** Users can export an analytics report as a PDF.

### 4.4 Budgets

- **FR-20:** Users can list months with budget data and retrieve budgets by account and month.
- **FR-21:** Users can save a monthly budget and its category envelopes.
- **FR-22:** Budget operations include automatic allocation, forecasts, simulations, suggestions, and moving funds between envelopes.

### 4.5 Savings goals

- **FR-23:** Users can list, create, retrieve, update, change status, and delete savings goals.
- **FR-24:** Users can add, update, and remove contributions for a goal.
- **FR-25:** Users can retrieve eligible transaction candidates and synchronize supported automatic contributions.
- **FR-26:** Goal progress is represented by goal and contribution records; the system does not perform a real-world transfer of funds.

### 4.6 Administration and audit

- **FR-27:** Administrators can list and search registered users and view account/import counts and access status.
- **FR-28:** Administrators can view user audit records and support notes and add support notes.
- **FR-29:** Administrators can suspend or restore user access, revoke sessions, and initiate password resets.
- **FR-30:** Administrators can retrieve operational status.
- **FR-31:** Administrative actions are recorded in an append-only audit log. Audit metadata excludes credentials and statement/transaction contents.

### 4.7 Realtime events

- **FR-32:** The backend supports authenticated Socket.IO connections and user-scoped event delivery.

## 5. Data requirements

### 5.1 Data entities

The database migrations define profiles, bank connections, bank accounts, transactions, classification results, statement imports, webhook events, budgets, budget envelopes, savings goals and contribution data, reports, analytics reports, anomalies, dismissed anomalies, admin audit logs, support notes, and admin user controls.

### 5.2 Data characteristics

- Monetary columns use PostgreSQL numeric types.
- User-owned finance records are associated with user identifiers.
- Foreign keys, check constraints, and unique indexes enforce relationships, valid values, and deduplication rules.
- Indexes support account/date, user/date, import, anomaly, and administrative lookups.
- Migrations define owner-oriented row-level security policies for user-facing tables. Backend data operations use a server-side service-role client and explicit owner filters.
- Statement storage uses a private Supabase Storage bucket with access policies.
- Administrative audit records are append-only through a database trigger.

## 6. Quality characteristics

### 6.1 Security

- Backend authentication middleware validates tokens for protected operations.
- Administrative routes additionally check the administrator role.
- Data queries scope records by user ownership. The backend uses a service-role Supabase client, which bypasses PostgreSQL RLS; database policies do not replace backend ownership checks.
- The API applies general and route-specific rate limits, request validation, and body/file-size limits.
- Banklink webhook requests are signature-checked before processing.
- Backend errors are returned without raw internal exception details.
- Supabase service-role and external provider credentials are consumed by backend services rather than the frontend.

### 6.2 Reliability

- Banklink webhook delivery IDs and transaction uniqueness/fingerprint mechanisms support duplicate-safe processing.
- Backend and frontend containers have health checks in Docker Compose; backend startup waits for Redis health, and frontend startup waits for backend health.
- Statement imports record processing status and transaction counts.

### 6.3 Usability and compatibility

- The product is delivered as a browser-based interface with pages covering authentication and the finance workflows listed in Section 3.1.
- The frontend uses responsive styling and chart components for financial visualization.

### 6.4 Maintainability

- Frontend, backend, and database migrations are maintained in separate repository directories.
- Backend route modules, controllers, middleware, and services are separated by responsibility.
- Frontend and backend package manifests define their own development, build, lint, and test commands.

## 7. Use cases

### UC-01: Import a statement

**Actor:** Authenticated user.
**Precondition:** The user has an account record and a CSV or PDF statement within the upload limit.
**Flow:** The user selects the account and file. The backend validates the request, stores the file, creates an import record, parses supported transactions, applies duplicate handling, updates account/import data, and returns the result.
**Result:** Successfully parsed transaction rows are associated with the selected account; processing status is recorded.

### UC-02: Connect an account through Banklink

**Actor:** Authenticated user.
**Flow:** The user starts a connection for a supported bank. The backend requests a provider link and stores connection metadata. Banklink later delivers a signed webhook; the backend validates and processes the delivery.
**Result:** Local connection/account state reflects processed provider events.

### UC-03: Review and export analytics

**Actor:** Authenticated user.
**Flow:** The user opens analytics, selects a supported period, reviews financial summaries and anomalies, optionally requests AI insights, and requests a PDF export.
**Result:** Analytics data or a generated PDF is returned; the AI feature depends on Gemini availability.

### UC-04: Manage a budget

**Actor:** Authenticated user.
**Flow:** The user selects an account and month, loads or saves budget envelopes, and may use allocation, forecast, simulation, suggestions, or fund adjustments.
**Result:** Budget data is stored and available for subsequent retrieval.

### UC-05: Manage a savings goal

**Actor:** Authenticated user.
**Flow:** The user creates or edits a goal, manages contributions, inspects eligible transaction candidates, and changes goal status as needed.
**Result:** Goal and contribution data are stored for progress display.

### UC-06: Administer user access

**Actor:** Administrator.
**Flow:** The administrator searches the user directory, reviews audit/support details, and can add a note, change access status, revoke sessions, or initiate a reset.
**Result:** The requested operation is performed and administrative activity is written to the audit log.

## 8. Repository verification map

| Requirement area | Source locations |
|---|---|
| Authentication and authorization | `backend/Routes/authRoutes.ts`, `backend/middleware/authenticate.ts`, `backend/controllers/authController.ts` |
| Account and statement workflows | `backend/Routes/accountRoutes.ts`, `backend/controllers/accountController.ts`, `backend/services/statementParser.ts` |
| Banklink integration | `backend/controllers/banklinkWebhookController.ts`, `backend/src/config/banklink.ts` |
| Analytics and PDF export | `backend/Routes/analyticsRoutes.ts`, `backend/controllers/analyticsController.ts`, `backend/services/analyticsServices.ts` |
| Budgets | `backend/Routes/budgetRoutes.ts`, `backend/controllers/budgetController.ts`, `backend/services/budgetServices.ts` |
| Savings goals | `backend/Routes/savingGoals.ts`, `backend/controllers/savingsController.ts`, `backend/services/savinggoalsServices.ts` |
| Administration and audit | `backend/Routes/adminRoutes.ts`, `backend/controllers/adminController.ts`, `backend/services/auditLog.ts` |
| Persistent data and access policies | `supabase/migrations/` |
| Runtime services | `docker-compose.yml`, `backend/package.json`, `frontend/package.json` |
