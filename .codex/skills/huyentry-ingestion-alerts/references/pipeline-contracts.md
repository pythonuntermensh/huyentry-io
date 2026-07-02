# Pipeline Contracts

## Ingestion Payload Fields

- `event_id`, `timestamp`, `environment`, `release`
- `exception.values[].type`, `exception.values[].value`, `exception.values[].mechanism.type`
- `exception.values[].stacktrace.frames[]` with `filename`, `function`, `lineno`, `colno`, `context_line`, `pre_context`, `post_context`
- `breadcrumbs[]` with `timestamp`, `category`, `message`, `level`, `data`
- `tags`, `user`, `contexts`, `request`, `sdk`, `extra`

## Normalized Event Fields

- Project and event identity: `project_id`, `event_id`, `_issue_id`
- Exception: `exception_type`, `exception_value`, `exception_mechanism`, `stack_trace`
- Context: `breadcrumbs`, `tags`, `user_id`, `user_email`, `user_ip`, `contexts`, `request_*`, `sdk_*`, `extra`
- Time: `timestamp`, `environment`, `release`

## Storage Ownership

- PostgreSQL `issues`: grouped state, counts, status, assignee, timestamps, search vector.
- PostgreSQL `issue_events`: recent event metadata for issue detail lists.
- ClickHouse `events`: full event payload.
- ClickHouse `event_hourly_stats`: trend aggregation.

## Alert Contract

- Rules belong to projects and include `conditions`, `severity`, `enabled`.
- Channels belong to rules and include `type`, `config`, and `throttleSeconds`.
- Telegram chat config supports `chat_id`, optional `topic_id`, and optional `bot_token`.
- Telegram DM config supports `user_id`.
- Webhook config supports `url` and optional `secret`.
- Email config supports `address`.
