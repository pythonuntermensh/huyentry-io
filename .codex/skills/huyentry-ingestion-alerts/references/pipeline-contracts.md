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
- Time: `timestamp`, `environment`, `release`, `level`

## Storage Ownership

- PostgreSQL `issues`: grouped state, counts, status, assignee, timestamps, search vector.
- PostgreSQL `issue_events`: recent event metadata for issue detail lists.
- ClickHouse `events`: full event payload.
- ClickHouse `event_hourly_stats`: trend aggregation.

## Alert Contract

- Rules belong to projects and include the simple `new_issue` condition, `severity`, `enabled`, and optional filters for `environment`, `release`, `level`, and `minEvents`.
- Channels belong to rules and include `type`, `config`, and `throttleSeconds`.
- Telegram chat config supports `chat_id` and optional `topic_id`.
- The Telegram bot token comes from `global_settings.telegram_bot_token`, with `TELEGRAM_BOT_TOKEN` as a fallback.
- Webhook config supports `url` and optional `secret`.
- The alerter records `sent`, `failed`, and `throttled` delivery history in PostgreSQL.
