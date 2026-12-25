# Coding Standards

**Project:** Finance Tracker  
**Standards version:** 1.0  
**Baseline:** 25 December 2026

## 1. Language and tooling

- Use TypeScript for frontend and backend application code.
- Keep strict TypeScript checks enabled; both `frontend/tsconfig.json` and `backend/tsconfig.json` enable `strict`.
- Use the package manager and lockfiles already in the repository: pnpm with `pnpm-lock.yaml`, `backend/pnpm-lock.yaml`, and `frontend/pnpm-lock.yaml`.
- Keep generated output out of source changes (`backend/dist`, `.next`, and build output).
- Run the relevant workspace ESLint, TypeScript build, and test commands before submitting a change.

## 2. Code organization

### 2.1 Frontend

- Keep route pages in `frontend/src/app/` using the Next.js App Router.
- Put shared navigation and UI elements in `components/`, reusable state/data behavior in `hooks/`, API and provider calls in `services/` or `lib/`, and domain types/utilities in `types/` and `utils/`.
- Keep page components focused on composing UI and managing page-level state. Move reusable calculations and repeated UI into named modules.
- Use React state/effects only for state and lifecycle needs. Prefer explicit event handlers and controlled form inputs for editable fields.
- Use semantic HTML, associated labels, accessible names, keyboard behavior, and visible status/error feedback.

### 2.2 Backend

- Mount route modules in `backend/index.ts`; keep endpoint definitions in `backend/Routes/`.
- Keep HTTP orchestration in controllers and reusable domain logic in `backend/services/`.
- Put authentication, validation, and rate limiting in middleware or route-level guards where their scope is clear.
- Reuse the existing request/response patterns and sanitized error handling.
- Do not add a separate deployable service for a finance domain unless the architecture and deployment are intentionally changed together.

## 3. TypeScript and naming

- Prefer explicit domain types for API payloads, database DTOs, and state models.
- Use `unknown` for caught errors and narrow it before reading properties.
- Avoid `any`; the backend ESLint config currently permits it, so review every use and prefer a defined type or a narrow cast.
- Use `PascalCase` for React components, types, and interfaces; use `camelCase` for variables and functions; use uppercase names for fixed constants.
- Name booleans as predicates (`isLoading`, `hasAccount`) and functions as actions (`saveBudget`, `listAccounts`).
- Use `async`/`await` for asynchronous flows and handle failure states explicitly.
- Keep naming consistent with the surrounding module when touching older files; use descriptive names for new modules.

## 4. API and data access

- Keep API routes under the existing `/api` domain prefixes and use the repository's JSON request/response conventions.
- Validate untrusted route parameters, query values, and request bodies before using them. Budget routes use Zod schemas; follow that validation approach for new structured inputs.
- Return suitable HTTP status codes and safe user-facing error messages. Do not return raw database/provider exceptions to clients.
- Scope every user-owned read, update, and delete by the authenticated user and the relevant parent record. Backend Supabase data operations use the service-role client, which bypasses RLS; explicit owner checks are required.
- Keep service-role keys, provider credentials, and webhook secrets in backend environment configuration. Never place them in `NEXT_PUBLIC_*` values, browser code, logs, test snapshots, or committed fixtures.
- Keep financial values in PostgreSQL numeric columns and validate amounts, currency values, dates, and status enums at the API boundary.
- Preserve idempotency and uniqueness protections in statement and webhook ingestion.

## 5. Security and privacy

- Treat all browser input and provider payloads as untrusted.
- Preserve authentication and administrator middleware on protected routes. Admin routes require administrator role and the MFA assurance claim enforced by `requireAdmin`.
- Preserve webhook signature verification over the raw request body and delivery-ID handling.
- Preserve request, upload, and provider-specific rate limits and file/body size caps.
- Keep statement storage private and do not add statement contents or transaction descriptions to audit metadata.
- Sanitize logs and avoid logging credentials, access tokens, full account numbers, or raw statement content.

## 6. UI, CSS, and brand usage

- Use existing CSS variables for color, typography, focus rings, surfaces, borders, and status colors rather than introducing near-duplicate hard-coded values.
- Follow the FINATS light/dark theme tokens and responsive layout patterns documented in the [Brand Guide](BRAND_GUIDE.md).
- Respect reduced-motion preferences where adding animation or transitions.
- Do not rely on color alone to communicate transaction type, budget status, or goal state; pair color with text or another clear cue.
- Use the existing icon style: simple inline line icons with consistent stroke, rounded joins, and accessible hidden/label treatment.

## 7. SQL migrations

- Add schema changes as ordered SQL migrations under `supabase/migrations/`.
- Include constraints and indexes with the affected ownership and query patterns in mind.
- Add or update RLS policies when table access changes. Document service-role behavior accurately; policies do not constrain service-role database requests.
- Keep migrations repeatable where the repository's migration style supports it and handle existing rows before adding uniqueness constraints.
- Never include real credentials or customer data in SQL migration files.

## 8. Tests and review

- Follow the [Testing Policy](TESTING_POLICY.md) for test selection and workspace commands.
- Add tests for changed behavior, especially financial calculations, ownership boundaries, ingestion idempotency, and user-visible validation states.
- Keep changes focused and update the SRS, architecture, user manual, or brand guide when behavior or user-facing language changes.

## 9. Formatting

The repository has ESLint configurations but no shared Prettier configuration. Use the applicable ESLint rules and keep formatting consistent within the file being changed. Avoid unrelated reformatting of existing files.
