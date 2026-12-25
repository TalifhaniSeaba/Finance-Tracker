# Testing Policy

**Project:** Finance Tracker  
**Policy version:** 1.0  
**Baseline:** 25 December 2026

## 1. Purpose

This policy defines the test evidence expected for changes to the Finance Tracker frontend, API, finance logic, integrations, and database-facing behavior. It uses the test runners and commands currently configured in the repository.

## 2. Test layers

### 2.1 Unit and service tests

Use focused tests for deterministic logic, including statement parsing, transaction classification, analytics calculations, budget allocation/forecasting, goal calculations, and input validation. Keep fixtures small, named for the condition they represent, and free of real customer information.

Backend service tests use TypeScript test files run with `tsx`. The configured backend `test` script currently runs the statement parser, analytics service, and budget service suites.

### 2.2 Frontend component tests

Use Jest with `ts-jest`, `jsdom`, and Testing Library for components, pages, utilities, and client-service behavior. Assert visible behavior, accessible labels, validation messages, loading/error states, and user interactions. Mock API and Supabase boundaries when the behavior under test does not require a live service.

### 2.3 API and integration checks

Use API-level tests for authentication, ownership checks, validation, rate limits, webhook handling, and request/response behavior. Use a dedicated test Supabase project and test accounts for tests that need real Supabase services. Never point tests at production finance data.

The configured `test:ratelimit` backend test uses Redis and is skipped when `REDIS_URL` is absent. Tests that use Redis must target an isolated test instance with a disposable database/keyspace.

### 2.4 Browser end-to-end tests

Use Playwright Chromium for important user journeys, including public navigation, sign-up/login form validation, account workflows, budgets, savings goals, analytics, and settings. Prefer route mocks for deterministic UI journeys. Use a separately configured backend only for tests explicitly intended to check live API health or authentication boundaries.

The Playwright config starts the Next.js development server when `E2E_BASE_URL` is not set. The API smoke test uses `E2E_API_URL` when configured, otherwise `http://127.0.0.1:5000`; it skips an unavailable local API only when neither `CI` nor `E2E_API_URL` is set.

## 3. What a change needs to test

- **UI changes:** add or update a component test for states and interactions; add an E2E assertion when the change affects a primary user journey.
- **Finance calculations:** test normal values, empty data, boundaries, negative/zero values where valid, date-window edges, rounding, and multi-currency behavior when applicable.
- **Statement ingestion:** cover supported file formats, malformed/empty content, wrong-bank statements, date parsing, repeated imports, and duplicate handling relevant to the change.
- **API changes:** cover authorization, owner scoping, request validation, success response, and relevant failure responses.
- **Authentication or administration changes:** cover unauthenticated, non-admin, and admin/MFA cases as applicable.
- **Provider changes:** cover valid and invalid signatures, duplicate webhook delivery, provider failures, and missing configuration without requiring live provider access in normal tests.
- **Database changes:** review migration order, constraints, indexes, ownership policies, and compatibility with existing records. Exercise the affected API/service behavior against a disposable database when feasible.

## 4. Test quality and data handling

- Tests must be repeatable and independent of test execution order.
- Avoid sleeps for synchronization; wait for an observable state or use deterministic test controls.
- Do not place credentials, access tokens, account numbers, statement contents, or customer records in committed fixtures or snapshots.
- Use fake identities and synthetic financial data. Store test-only credentials in ignored local environment files or CI secrets.
- Test failures should identify the behavior and relevant input without dumping secrets or sensitive provider payloads.
- Keep assertions focused on externally observable behavior rather than private implementation details.
- When changing a bug, add a regression case that fails before the fix and passes after it.

## 5. Local commands

Run commands from the repository root:

```bash
pnpm --dir frontend test
pnpm --dir frontend test:e2e
pnpm --dir backend test
pnpm --dir backend test:ratelimit
pnpm --dir frontend lint
pnpm --dir frontend build
pnpm --dir backend lint
pnpm --dir backend build
```

`pnpm --dir backend test:ratelimit` needs a reachable test Redis configured through `REDIS_URL`. The root `test` script is a placeholder and does not aggregate workspace tests, so use the workspace commands above.

## 6. Review and release gate

For each change, run the tests that cover the affected area and record any required external-service setup or skipped checks in the change description. Before a release, run the frontend and backend unit/service suites, E2E suite, lint checks, and production builds. Resolve failures before release or document a specific, reviewed reason for a test to be skipped.

No repository-wide coverage threshold is configured. New tests should provide meaningful behavioral coverage for the changed risk rather than target an arbitrary percentage.

## 7. Current test inventory

- Frontend Jest suites live under `frontend/src/app/` and use `frontend/test/setup.ts`.
- Playwright suites live under `frontend/e2e/` and run in Chromium.
- Backend service tests live under `backend/services/`.
- The Redis rate-limit test lives at `backend/scripts/ratelimit.test.ts`.
