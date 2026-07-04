# Huyentry System Map

## Core Entity Model

- Organization owns users and projects.
- Project owns DSN keys, API keys, alert rules, source maps, issues, and issue events.
- Issue groups events by project and fingerprint.
- Issue event metadata is duplicated in PostgreSQL for fast issue-detail lists; full payloads live in ClickHouse.
- User roles are `superadmin`, `admin`, `member`, and `guest`.

## Critical Flows

### Ingestion

1. SDK posts to `/api/ingest/:dsnKey`.
2. API resolves project by `projects.dsnPublic`.
3. API checks Redis rate limit by project id.
4. API normalizes exception, stack, breadcrumbs, user, tags, request, contexts, SDK info, and extra fields.
5. API generates fingerprint and creates or updates an issue in PostgreSQL.
6. API publishes the enriched event to RabbitMQ with `_issue_id`.
7. API writes PostgreSQL event metadata.
8. Worker writes full event payload and hourly stats to ClickHouse.

### Query

1. UI authenticates with JWT.
2. API loads the current user/session.
3. Every list/detail route must scope data to the user's organization.
4. Dashboard combines PostgreSQL issue stats with ClickHouse event analytics.

### Alerts

1. Alert rules are configured per project.
2. Channels belong to alert rules.
3. The supported trigger is `new_issue`, with optional filters for environment, release, level, and minimum issue events.
4. Supported channel types are `telegram_chat` and `webhook`.
5. Delivery history records sent, failed, and throttled attempts.
6. Throttling happens per project, rule, issue/event type, and channel.

## Roadmap Priorities

- P0: reliable ingestion, issue triage, projects, auth, alerts, dashboard.
- P1: source maps, full-text search, bulk actions, release/environment analytics, GitHub/GitLab links.
- P2: AI severity, root cause, fix generation, MCP server, deploy handoff, custom dashboards.
