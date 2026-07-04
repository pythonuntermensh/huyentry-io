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

For LabelsDev service-by-service rollout, see [docs/integrations/labelsdev-services.md](docs/integrations/labelsdev-services.md).

### JavaScript / Vue / Nuxt
```js
import { Huyentry } from '@huyentry/js';
const huyentry = new Huyentry({
  dsn: 'https://<your_public_key>@<your_host>/api/ingest/<your_public_key>',
  environment: 'production',
});
```

### Python
```python
import huyentry
huyentry.init(dsn="https://<key>@<host>/api/ingest/<key>")
```

### Node.js / Bun
```js
import Huyentry from '@huyentry/node';
const huyentry = new Huyentry({ dsn: '...' });
```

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
