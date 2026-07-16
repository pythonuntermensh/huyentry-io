# Huyentry.io — Error Monitoring Platform

Self-hosted error tracking & monitoring platform with AI-first approach.

## Stack

- **Backend:** Bun + Elysia (TypeScript)
- **Frontend:** Nuxt 3 + Vue 3 + Tailwind CSS
- **Database:** PostgreSQL (metadata) + ClickHouse (events)
- **Queue:** RabbitMQ
- **Cache:** Redis
- **Storage:** MinIO (S3-compatible)

## Quick Start

```bash
# Copy env
cp .env.example .env

# Start all services
docker compose up --build

# Open frontend
open http://localhost:8080
```

`docker compose up` starts PostgreSQL, ClickHouse, RabbitMQ, Redis, MinIO, Keycloak, API, worker, alerter, and web. The API runs PostgreSQL migrations automatically before starting.

The frontend is served at `http://localhost:8080`. Browser-facing API URLs default to `http://127.0.0.1:3001` and `http://127.0.0.1:3000` so they do not collide with other local dev servers bound to `localhost`.

## First Login

On first deploy, a superadmin is created:
- Email: from `SUPERADMIN_EMAIL` in `.env` (default: `admin@huyentry.local`)
- Password: from `SUPERADMIN_PASSWORD` in `.env` (default: `huyentry_admin`)
- File: `/data/initial_admin_password.txt` inside the API container

For local Docker runs, `SUPERADMIN_SYNC_PASSWORD=true` keeps the existing superadmin password synchronized with `.env`. Set it to `false` outside development.

Read the current bootstrap password:

```bash
docker compose logs api | grep -A6 "INITIAL SUPERADMIN"
docker compose exec api cat /data/initial_admin_password.txt
```

## Local Keycloak Login

The bundled Keycloak is available at `http://localhost:8082/admin`.

- Admin: `admin` / `admin`
- Demo user: `demo@huyentry.local` / `demo123`
- Realm: `huyentry`
- Client ID: `huyentry-web`

To use an external OIDC provider, update the `OIDC_*` values in `.env`.

## Replaceable Storage

MinIO is the default S3-compatible provider. To use another provider, update `S3_ENDPOINT`, `S3_PORT`, `S3_USE_SSL`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, and `S3_SECRET_KEY` in `.env`.

## Architecture

```
SDK → Ingestion API (3000) → RabbitMQ → Worker → PostgreSQL + ClickHouse
                                                    ↓
Browser ← Nuxt Frontend (8080) ← Query API (3001) ←─┘
                                          ↓
                                    Alerter → Telegram / Webhook
```

## SDK Integration

SDKs use the shared `0.2.0` event contract. The older [LabelsDev guide](docs/integrations/labelsdev-services.md) is retained as historical context only.

### JavaScript / Vue / Nuxt
```js
import { init } from '@huyentry/js';
const huyentry = init({
  dsn: 'https://<your_public_key>@<your_host>/api/ingest/<your_public_key>',
  environment: 'production',
  release: 'frontend@<git-sha>',
  service: 'frontend',
  component: 'user',
});
```

Vue applications install `huyentryPlugin` from `@huyentry/vue` with the same options.

### Python
```python
import huyentry
client = huyentry.init(
    dsn="https://<key>@<host>/api/ingest/<key>",
    environment="production",
    release="service@<git-sha>",
    service="service",
    component="api",
)
```

### Node.js / Bun
```js
import { init } from '@huyentry/node';
const huyentry = init({
  dsn: 'https://<key>@<host>/api/ingest/<key>',
  environment: 'production',
  release: 'service@<git-sha>',
  service: 'service',
  component: 'worker',
});
```

All clients provide scoped context, `captureException`, `captureMessage`, breadcrumbs, tags/contexts, `beforeSend`, `flush(timeout)`, and `shutdown(timeout)`. Server integrations isolate request/task context with AsyncLocalStorage, `contextvars`, or thread-local scope.

## Services

| Service | Port | Description |
|---------|------|-------------|
| api | 3000, 3001 | Ingestion + Query API |
| worker | — | Event processor |
| alerter | — | Alert dispatcher |
| web | 8080 | Nuxt frontend |
| keycloak | 8082 | Local OIDC provider |
| postgres | 5432 | Metadata DB |
| clickhouse | 8123, 9000 | Events DB |
| rabbitmq | 5672, 15672 | Message queue |
| redis | 6379 | Cache |
| minio | 9001, 9002 | File storage |
