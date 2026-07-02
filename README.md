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
docker compose up -d

# Run database migrations
docker compose exec api bun run packages/api/src/db/migrate.ts

# Open frontend
open http://localhost:8080
```

## First Login

On first deploy, a superadmin is created:
- Email: from `SUPERADMIN_EMAIL` in `.env` (default: `admin@huyentry.local`)
- Password: randomly generated, printed in API container logs
- File: `/data/initial_admin_password.txt` inside the API container

You will be forced to change password on first login.

## Architecture

```
SDK → Ingestion API (3000) → RabbitMQ → Worker → PostgreSQL + ClickHouse
                                                    ↓
Browser ← Nuxt Frontend (8080) ← Query API (3001) ←─┘
                                          ↓
                                    Alerter → Telegram / Webhook
```

## SDK Integration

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
| postgres | 5432 | Metadata DB |
| clickhouse | 8123, 9000 | Events DB |
| rabbitmq | 5672, 15672 | Message queue |
| redis | 6379 | Cache |
| minio | 9001, 9002 | File storage |
