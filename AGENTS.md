# AGENTS.md

## Project

Huyentry.io is a self-hosted Sentry-like error monitoring platform with an AI-first roadmap.
It ingests SDK events, groups them into issues, stores metadata in PostgreSQL and event data in ClickHouse, then exposes dashboards, issue triage, project settings, alerts, and future AI analysis.

## Stack

- Runtime/package manager: Bun.
- Backend: Elysia + TypeScript in `packages/api`.
- Worker: RabbitMQ consumer + ClickHouse writer in `packages/worker`.
- Alerter: notification worker in `packages/alerter`.
- Frontend: Nuxt 3 + Vue 3 + Tailwind CSS in `packages/web`.
- Storage: PostgreSQL for metadata, ClickHouse for event/time-series data, RabbitMQ for queues, Redis for cache/rate limits only, MinIO for source maps and attachments.
- SDKs: JavaScript, Vue, Node/Bun, Python, and Spring Boot under `packages/sdks`.

## Local Commands

- Install dependencies: `bun install`
- Start all services: `docker compose up -d`
- Run DB migrations: `docker compose exec api bun run packages/api/src/db/migrate.ts`
- Frontend dev server: `bun run --cwd packages/web dev`
- Frontend build: `bun run --cwd packages/web build`
- API typecheck: `bunx tsc --noEmit -p packages/api/tsconfig.json`
- Worker typecheck: `bunx tsc --noEmit -p packages/worker/tsconfig.json`
- Alerter typecheck: `bunx tsc --noEmit -p packages/alerter/tsconfig.json`

## Repository Rules

- Commit messages should use Conventional Commit style, especially `feat: what changed`.
- Do not commit `.env`, `.env.local`, `node_modules`, `.nuxt`, `.output`, `dist`, `.data`, `__pycache__`, logs, or local compose overrides.
- Keep changes scoped. Do not refactor unrelated packages while fixing a feature.
- Prefer existing package patterns over introducing new frameworks or service layers.

## Backend Invariants

- All query APIs must be scoped to the authenticated user's organization.
- Ingestion must authenticate by public DSN, apply project rate limiting, normalize payloads, generate fingerprints, and update/create the PostgreSQL issue before publishing the event with `_issue_id`.
- RabbitMQ is the queue. Redis is only for cache, sessions, and rate limits.
- ClickHouse stores full event payloads and time-series aggregates. PostgreSQL stores orgs, users, projects, issues, event metadata, alert rules, API keys, source maps, and global settings.
- Alert rules are per-project, use the simple `new_issue` trigger, support filters for environment/release/level/min events, and can target Telegram chat/topic or webhook.

## Frontend Rules

- Build operational product screens, not marketing pages.
- Use Tailwind tokens and shared classes from `packages/web/assets/css/main.css`.
- Keep pages dense, scannable, and stable across desktop and mobile. Avoid nested cards, oversized hero typography inside app screens, negative letter spacing, and decorative blobs.
- Use `@nuxt/icon`/Phosphor icons for icon buttons and tool affordances.
- Dashboard, issues, project settings, alerts, and issue detail screens should feel like an incident operations console.

## Local Skills

- Use `$huyentry-product-architecture` for product planning, data model work, auth, org/project/issue behavior, and cross-service architecture.
- Use `$huyentry-frontend-ui` for Nuxt/Tailwind screen design and interaction work.
- Use `$huyentry-ingestion-alerts` for SDK payloads, ingestion, fingerprinting, RabbitMQ, ClickHouse, alert rules, and source maps.
