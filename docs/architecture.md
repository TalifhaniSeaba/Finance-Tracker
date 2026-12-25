# Finance Tracker Architecture

![Finance Tracker C4 container architecture](assets/architecture.svg)

## Architecture classification

Finance Tracker is a **layered client/server web application with a modular monolith backend**. The Next.js frontend and Express API are separate application processes. The backend's route, controller, middleware, and service modules run together in one Express application and are deployed as one backend service. Redis is a supporting runtime service. Supabase, Banklink, and Gemini are external systems.

It has a **tiered client/server topology**: presentation, API, and managed data/service responsibilities are separated across application processes and external platforms. Logical code layers and physical deployment tiers are different concepts: several backend code layers run in the same API process. The finance domains are modules inside that process, not independently deployed microservices. Banklink and Gemini integrations are external dependencies, not separate Finance Tracker domain services.

The diagram uses a C4 **container view**: runnable applications and data stores are shown inside the Finance Tracker system boundary, with external managed systems outside it. C4 recommends identifying element type and technology, labelling each unidirectional relationship, and naming the communication protocol between containers. The diagram follows those conventions and draws response and webhook flows separately so every arrow has one direction. [C4 notation and review guidance](https://c4model.com/diagrams/notation) · [Microsoft: layers and tiers](https://learn.microsoft.com/en-us/azure/architecture/guide/architecture-styles/n-tier) · [Microsoft: microservices](https://learn.microsoft.com/en-us/azure/architecture/guide/architecture-styles/microservices)

## Components

- **Next.js frontend:** browser interface and client-side Supabase session use; calls the backend over REST and Socket.IO.
- **Express API:** authentication, accounts, statement parsing, analytics, budgets, savings goals, administration, and Banklink webhook handling. Its domain logic is organized into routes, controllers, middleware, and services within one server application.
- **Redis:** cache and distributed rate-limit state in the supplied Compose topology.
- **Supabase Auth:** browser session/MFA/password reset operations and backend token validation/admin identity operations.
- **Supabase PostgreSQL:** finance, analytics, and administration records with schema constraints, indexes, and RLS policies. The backend data client uses the service-role key, so API queries rely on explicit owner scoping; service-role database requests bypass RLS enforcement.
- **Supabase Storage:** private statement-file bucket used by the backend statement-import flow.
- **Banklink:** account link-request provider and source of signed webhook deliveries.
- **Google Gemini:** optional provider for analytics insights and report content.

## Main data flows

### Browser requests and events

The browser calls the Express API using REST and a Supabase access token. API responses return to the browser. The frontend also opens an authenticated Socket.IO connection, and the backend sends user-scoped events over that connection.

### Statement import

1. The frontend posts a file name and base64 content to `/api/accounts/:accountId/statements`.
2. The backend checks account ownership, file size, content encoding, and supported file type.
3. The backend stores the file in the private statement bucket and creates a statement-import record.
4. CSV/PDF parsing extracts supported rows; transaction classification and fingerprint logic prepare records.
5. Transaction rows are inserted/upserted with duplicate handling, and account/import metadata is updated.

### Banklink connection

1. The frontend asks the API to start a connection for an account.
2. The backend checks account source and bank support, creates a Banklink link request, and stores connection metadata.
3. Banklink sends a signed webhook to the backend.
4. The backend validates the signature and delivery identifier, then processes provider account/transaction data.

### Analytics and AI

The API calculates analytics for the authenticated user's data. For optional AI insights, it sends analytics context to Gemini and receives generated content. Analytics PDF generation runs in the backend.

## Container deployment

`docker-compose.yml` defines Redis, backend, and frontend services. Redis is password-protected and has a memory cap, LRU eviction, and a health check. Backend startup waits for Redis health; frontend startup waits for the backend health endpoint. Supabase and provider APIs are external to this Compose topology.
