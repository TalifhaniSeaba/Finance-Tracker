# Finance Tracker

A personal finance web app for consolidating account activity, importing statements, tracking budgets and savings goals, and reviewing financial analytics. The application supports Banklink account linking, CSV/PDF statement imports, optional AI-generated insights, and PDF analytics exports.

> Finance Tracker provides informational tools. It does not initiate payments or replace professional financial advice.

## Features

- Email/password authentication and profile management through Supabase Auth.
- Account records with either Banklink connection or statement-import source.
- CSV/PDF statement parsing, transaction classification, and duplicate-aware import.
- Dashboard and analytics for cash flow, balances, categories, and anomaly review.
- Monthly budgets with envelopes, forecasts, simulations, suggestions, and fund adjustments.
- Savings goals with contributions and supported transaction linking/synchronization.
- Optional Gemini AI insights and server-generated PDF analytics reports.
- Administrator console with user access management, support notes, operational status, and audit history.
- Authenticated user-scoped Socket.IO events.

## Architecture

![Finance Tracker system architecture](docs/assets/architecture.svg)

Architecture: layered client/server application with a modular monolith API.

See [architecture diagram and data flows](docs/architecture.md), [SRS](docs/SRS.md), and [Software Architecture Specification](docs/SAS.md).

## Tech stack

- **Frontend:** Next.js 16, React 19, TypeScript, Tailwind CSS 4, and Recharts.
- **Backend:** Node.js 22+, Express 5, TypeScript, and Socket.IO.
- **Data and authentication:** Supabase Auth, PostgreSQL, and private Supabase Storage; Redis supports rate limiting and runtime services.
- **Integrations:** Banklink for linked accounts and Google Gemini for optional AI insights.
- **Reports and imports:** PDFKit for PDF exports, with CSV/PDF statement parsing.
- **Tooling and deployment:** pnpm, Docker Compose, Jest, and Playwright.

## Project documents

- [Software Requirements Specification (SRS)](docs/SRS.md)
- [Software Architecture Specification (SAS)](docs/SAS.md)
- [Architecture diagram and data flows](docs/architecture.md)
- [Testing Policy](docs/TESTING_POLICY.md)
- [Coding Standards](docs/CODING_STANDARDS.md)
- [FINATS Brand Guide](docs/BRAND_GUIDE.md)
- [FINATS User Manual](docs/USER_MANUAL.md)

## Repository layout

```text
frontend/                 Next.js application
backend/                  Express API, services, and Socket.IO server
supabase/migrations/      Database schema, RLS, and storage migrations
docs/                     System specifications, architecture, policy, brand, and user docs
```

## Requirements

- Node.js 22+
- pnpm 10+
- Docker and Docker Compose for container-based local use
- A configured Supabase project
- Optional: Banklink credentials for live bank connections; Gemini API key for AI insights

## Local development

Install each application workspace:

```bash
pnpm --dir backend install
pnpm --dir frontend install
```

Configure backend environment variables in `backend/.env` and frontend variables in `frontend/.env.local`. Do not commit either file. Use the variable names referenced in backend configuration and frontend Supabase/API configuration; at minimum configure Supabase URL and anon key, and provide the Supabase service-role key only to the backend. Add Banklink/Gemini values only when using those integrations.

Start the backend and frontend in separate terminals:

```bash
pnpm --dir backend dev
```

```bash
pnpm --dir frontend dev
```

The frontend runs on port 3000 and the backend on port 5000 by default. Set `NEXT_PUBLIC_API_URL` in the frontend environment if the API uses a different address. Apply the SQL files in `supabase/migrations/` to the target Supabase project in order before using database-backed features.

## Docker Compose

Provide deployment environment variables for `REDIS_PASSWORD`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_ANON_KEY`; set backend provider/database secrets through a secure deployment environment or a private backend env file. Then run:

```bash
docker compose up --build
```

The frontend defaults to `http://localhost:3000`, the backend to `http://localhost:5000`, and Redis is internal to the Compose network. Override ports and `FRONTEND_ORIGIN`/`NEXT_PUBLIC_API_URL` as needed. Supabase and external providers remain external services.

## Useful commands

```bash
pnpm --dir backend dev
pnpm --dir backend build
pnpm --dir backend lint
pnpm --dir backend test
pnpm --dir frontend dev
pnpm --dir frontend build
pnpm --dir frontend lint
pnpm --dir frontend test
pnpm --dir frontend test:e2e
```

## Configuration and security

- Never commit `.env`, `.env.local`, provider credentials, Supabase service-role keys, webhook secrets, or production Redis passwords.
- `NEXT_PUBLIC_*` values are bundled into the browser and must contain only values intended to be public.
- Restrict production CORS origins and use HTTPS for the frontend, API, and webhook endpoint.
- Keep statement storage private and retain the supplied RLS/storage policies. Review migrations and policies before production changes.
- Rotate credentials immediately if they were committed to source control or shared outside the intended secret store.

## Service dependencies

The application provides account management, transaction ingestion, analytics, budgeting, savings goals, and administrative workflows described in the [SRS](docs/SRS.md). Banklink connection and Gemini insights depend on their external service configuration.

## License

See [LICENSE](LICENSE).
