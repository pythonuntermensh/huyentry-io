---
name: huyentry-product-architecture
description: "Use when working on Huyentry product architecture, Sentry-like feature planning, organizations/projects/issues/auth data model changes, analytics contracts, source maps, AI-agent roadmap features, or cross-service behavior spanning API, worker, alerter, web, and SDK packages."
---

# Huyentry Product Architecture

## Workflow

1. Read `AGENTS.md` and skim `SPECIFICATION.md` for product intent.
2. Inspect the relevant package before editing: `packages/api`, `packages/web`, `packages/worker`, `packages/alerter`, or `packages/sdks`.
3. Preserve the core architecture: SDK -> ingestion API -> RabbitMQ -> worker -> PostgreSQL/ClickHouse -> query API -> Nuxt UI.
4. Keep organization scoping, project scoping, and role checks explicit on every query/mutation route.
5. Validate with the narrowest useful check, such as package typecheck, frontend build, or a Docker Compose smoke test.

## Product Invariants

- Treat Huyentry as a self-hosted incident operations console, not a public SaaS landing product.
- PostgreSQL is the source of truth for metadata and relational entities.
- ClickHouse is the source of truth for full event payloads, trends, and time-series analytics.
- RabbitMQ is the event and alert queue. Do not replace queues with Redis.
- AI features should be designed as inspectable human-approved workflows: analysis, suggested fix, approval, agent action, approval, deploy.

## File Map

- `packages/api/src/routes`: REST API for auth, projects, issues, analytics, alerts, source maps, OIDC, and ingestion.
- `packages/api/src/db/schema.ts`: Drizzle PostgreSQL schema.
- `packages/api/src/db/clickhouse.ts`: ClickHouse client and event tables.
- `packages/api/src/db/rabbitmq.ts`: event and alert queue publishing.
- `packages/web/pages`: Nuxt app screens.
- `packages/worker/src/main.ts`: ClickHouse event writer.
- `packages/alerter/src/main.ts`: alert dispatch worker.
- `packages/sdks`: client SDKs that must preserve ingestion payload compatibility.

## References

Read `references/system-map.md` when a task touches more than one package, changes data ownership, or requires product-roadmap judgment.
