---
name: huyentry-ingestion-alerts
description: "Use when modifying Huyentry SDK event payloads, DSN ingestion, fingerprinting, issue grouping, Redis rate limiting, RabbitMQ event publishing, ClickHouse event storage, source maps, alert rules, Telegram/webhook/email dispatch, or worker/alerter behavior."
---

# Huyentry Ingestion Alerts

## Workflow

1. Read `AGENTS.md` and inspect the touched route/worker/SDK files.
2. Preserve the ingestion contract accepted by `packages/api/src/routes/ingest.ts`.
3. Keep issue grouping deterministic: exception type, exception value, and normalized stack drive fingerprinting.
4. Ensure new fields are represented consistently across SDK payloads, ingestion normalization, PostgreSQL metadata when needed, and ClickHouse full event storage.
5. Keep alerts project-scoped and channel-throttled.
6. Validate with package typechecks and, when services are running, an SDK/demo ingestion smoke test.

## Non-Negotiables

- Do not bypass DSN validation.
- Do not remove project rate limiting.
- Do not publish an event without `_issue_id` once issue grouping is expected downstream.
- Do not use Redis as an event queue.
- Do not leak events across organizations or projects in query APIs.

## References

Read `references/pipeline-contracts.md` before changing ingestion payloads, SDKs, worker storage, or alert dispatch behavior.
