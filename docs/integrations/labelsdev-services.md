# LabelsDev Services Integration Guide

This guide describes how to connect the local LabelsDev services to Huyentry.
It is intentionally a planning/implementation guide only: no external service is connected by this document.

## Model

Use one Huyentry project per deployable application or worker, not one project for the whole repo.

Shared libraries such as `lk-core/integration`, `lk-core/common-auth`, and UI packages under `lk-clients/packages/*` should not have their own DSN. They should be represented by the service or frontend app that executes the code.

Recommended common env names:

```env
HUYENTRY_DSN=http://<dsn_public>@host.docker.internal:3000/api/ingest/<dsn_public>
HUYENTRY_ENVIRONMENT=production
HUYENTRY_RELEASE=2026.07.05-<git_sha>
HUYENTRY_SERVICE=lk-marketing-api
```

For browser apps use Vite-prefixed env:

```env
VITE_HUYENTRY_DSN=http://<dsn_public>@127.0.0.1:3000/api/ingest/<dsn_public>
VITE_HUYENTRY_ENVIRONMENT=production
VITE_HUYENTRY_RELEASE=2026.07.05-<git_sha>
```

Address rules:

- Browser on local machine: `http://<key>@127.0.0.1:3000/api/ingest/<key>`
- Container in a separate compose on Docker Desktop: `http://<key>@host.docker.internal:3000/api/ingest/<key>`
- Container in the same Docker network as Huyentry API: `http://<key>@api:3000/api/ingest/<key>`
- Production: `https://<key>@monitoring.<company-domain>/api/ingest/<key>`

## Project Matrix

| Service | Stack | Huyentry project | Integration option | Notes |
| --- | --- | --- | --- | --- |
| `lk-core/zamonolit` | Spring Boot 3 / Java 17 | `lk-core-zamonolit` | Spring Boot SDK | Main backend, highest priority. Auto-capture MVC errors and add manual capture around async/batch jobs. |
| `lk-core/registration` | Spring Boot 3 / Java 17 | `lk-core-registration` | Spring Boot SDK | Capture web/API exceptions, RabbitMQ listener failures, SES/Telegram failures. |
| `lk-core/telegram` | Spring Boot / RabbitMQ / Telegram bots | `lk-core-telegram` | Spring Boot SDK + listener wrappers | Mostly worker-style. Capture message handler exceptions manually. |
| `lk-core/compression` | Spring Boot / RabbitMQ / S3 / media processing | `lk-core-compression` | Spring Boot SDK + worker wrappers | Important to tag media id, job id, bucket/key, but avoid leaking signed URLs. |
| `lk-core/document-builder` | Spring Boot / Kafka / S3 / document generation | `lk-core-document-builder` | Spring Boot SDK + Kafka listener wrappers | Tag request id, document type, output key hash or short id. |
| `lk-core/document-renderer` | Bun / TypeScript / Kafka / Playwright / S3 | `lk-core-document-renderer` | Node/Bun SDK | Capture startup failures, Kafka message failures, render/upload failures. |
| `lk-core/notifications` | Bun / Elysia / RabbitMQ / PostgreSQL | `lk-core-notifications` | Node/Bun SDK | Capture HTTP route errors and RabbitMQ consumer errors. |
| `lk-core/integration` | Java library | No separate project | Capture in caller | Shared DTO/library module. Do not add DSN here. |
| `lk-core/common-auth` | Java library | No separate project | Capture in caller | Shared auth module. Do not add DSN here. |
| `lk-core/krakend` | Gateway + Go plugin | Optional `lk-core-gateway` | Manual HTTP event or future Go SDK | Only worth doing if gateway/plugin errors matter. Otherwise backend services will catch enough. |
| `lk-marketing` | FastAPI / Celery / PostgreSQL | `lk-marketing-api`, optional `lk-marketing-worker` | Python SDK | API and worker can share project or be split if noise is high. |
| `lk-clients/apps/arcadia-admin` | Vite / Vue | `lk-clients-arcadia-admin` | Vue SDK | Replace or coexist with current `@openbug/sdk`. |
| `lk-clients/apps/arcadia-frontend` | Vite / Vue | `lk-clients-arcadia-frontend` | Vue SDK | Browser DSN must be public-safe. |
| `lk-clients/apps/arcadia-marketing-admin` | Vite / Vue | `lk-clients-marketing-admin` | Vue SDK | Same entry-point pattern as other Vue apps. |
| `lk-clients/apps/arcadia-marketing-frontend` | Vite / Vue | `lk-clients-marketing-frontend` | Vue SDK | Same entry-point pattern as other Vue apps. |
| `lk-clients/apps/artistium` | Vite / Vue | `lk-clients-artistium` | Vue SDK | Same entry-point pattern as other Vue apps. |
| `lk-clients/apps/artistium-admin` | Vite / Vue | `lk-clients-artistium-admin` | Vue SDK | Same entry-point pattern as other Vue apps. |
| `lk-release-importer` | FastAPI / Celery / PostgreSQL | `lk-release-importer` | Python SDK | Capture API and import task failures. Tag task id, import type, source. |
| `lk-release-exporter` | FastAPI / DDEX export | `lk-release-exporter` | Python SDK | Capture export/build/delivery failures. Tag aggregator and release uuid. |
| `lk-support` | FastAPI / Kafka / Redis / PostgreSQL | `lk-support` | Python SDK | Capture request errors and Kafka integration failures. Reuse request id/trace id as tags. |

## Huyentry Setup

1. Start Huyentry:

   ```bash
   docker compose up -d
   ```

2. Open `http://localhost:8080`.

3. Create one project for each deployable service/app from the matrix.

4. Copy each project's public DSN.

5. Store DSNs in the target service env/secrets, never in source code.

6. Create basic alert rules:
   - `environment = production`
   - `level = error` or empty until SDK level is consistently sent
   - Telegram chat/topic or webhook channel
   - throttle around `300` seconds for noisy workers

7. Validate one service at a time with a deliberate test exception.

## Spring Boot Services

Applies to:

- `lk-core/zamonolit`
- `lk-core/registration`
- `lk-core/telegram`
- `lk-core/compression`
- `lk-core/document-builder`

Use the Spring Boot SDK from `packages/sdks/spring-boot`.
Before connecting real services, publish it to an internal Maven repository or install it locally for development.

Example dependency shape:

```xml
<dependency>
  <groupId>com.huyentry</groupId>
  <artifactId>huyentry-spring-boot</artifactId>
  <version>0.1.0</version>
</dependency>
```

Example `application.yml`:

```yaml
huyentry:
  dsn: ${HUYENTRY_DSN:}
  environment: ${HUYENTRY_ENVIRONMENT:production}
  release: ${HUYENTRY_RELEASE:local}
```

For ordinary MVC services, the auto-configuration captures unhandled MVC exceptions.
For message consumers and background work, capture manually where the job context is known:

```java
import com.huyentry.sdk.Huyentry;

try {
    handleMessage(message);
} catch (Exception error) {
    Huyentry.captureException(error);
    throw error;
}
```

Recommended tags/context to add later:

- `service`
- `message_type`
- `request_id`
- `media_uuid`
- `document_uuid`
- `release_uuid`
- `queue`
- `topic`

Do not put tokens, signed URLs, raw user documents, or full payment payloads into tags/extra.

## Bun / Node Services

Applies to:

- `lk-core/document-renderer`
- `lk-core/notifications`

Use `@huyentry/node` or `@huyentry/js` from `packages/sdks`.
Before real rollout, publish it to a private npm registry or consume it as a workspace/file dependency.

Generic init:

```ts
import Huyentry from '@huyentry/node';

const huyentry = new Huyentry({
  dsn: process.env.HUYENTRY_DSN!,
  environment: process.env.HUYENTRY_ENVIRONMENT || 'production',
  release: process.env.HUYENTRY_RELEASE,
});
```

`document-renderer` integration points:

```ts
try {
  const pdf = await renderPdf(request);
  await uploadPdf(request.outputS3Key, pdf);
} catch (error) {
  huyentry.captureException(error as Error, {
    tags: {
      service: 'lk-core-document-renderer',
      requestId: request.requestId,
      renderKind: request.renderKind,
    },
  });
  await sendStatus(request, 'FAILED', error instanceof Error ? error.message : String(error));
}
```

`notifications` integration points:

- Elysia route error hook
- RabbitMQ consumer `catch`
- startup `consumeNotifications().catch(...)`

```ts
consumeNotifications().catch((error) => {
  huyentry.captureException(error instanceof Error ? error : new Error(String(error)), {
    tags: { service: 'lk-core-notifications', mechanism: 'rabbitmq_consumer_startup' },
  });
});
```

## FastAPI Services

Applies to:

- `lk-marketing`
- `lk-release-importer`
- `lk-release-exporter`
- `lk-support`

Use `packages/sdks/python/huyentry.py`.
Before real rollout, package it internally or vendor it as a tiny module in each service.

Common init:

```python
import os
import huyentry

huyentry.init(
    dsn=os.environ["HUYENTRY_DSN"],
    environment=os.getenv("HUYENTRY_ENVIRONMENT", "production"),
    release=os.getenv("HUYENTRY_RELEASE"),
)
```

Common FastAPI middleware:

```python
from fastapi import Request

@app.middleware("http")
async def huyentry_middleware(request: Request, call_next):
    try:
        return await call_next(request)
    except Exception as exc:
        huyentry.capture_exception(
            exc,
            mechanism="fastapi",
            tags={
                "service": os.getenv("HUYENTRY_SERVICE", "unknown"),
                "path": request.url.path,
                "method": request.method,
            },
        )
        raise
```

For Celery services:

```python
from celery.signals import task_failure

@task_failure.connect
def capture_celery_failure(sender=None, task_id=None, exception=None, **kwargs):
    huyentry.capture_exception(
        exception,
        mechanism="celery",
        tags={
            "service": os.getenv("HUYENTRY_SERVICE", "unknown"),
            "task": getattr(sender, "name", "unknown"),
            "task_id": str(task_id),
        },
    )
```

Service-specific tags:

- `lk-marketing`: `account_id`, `campaign_id`, `job_id`, `provider`, `stage`
- `lk-release-importer`: `task_id`, `source`, `release_uuid`, `import_kind`
- `lk-release-exporter`: `release_uuid`, `aggregator`, `export_format`, `delivery_kind`
- `lk-support`: `ticket_id`, `request_id`, `trace_id`, `user_uuid`, `kafka_topic`

## Vite / Vue Frontends

Applies to all `lk-clients/apps/*`.

There is already `@openbug/sdk` in the apps. Huyentry can be introduced in two ways:

1. Keep OpenBug for manual user bug reports and add Huyentry only for automatic runtime errors.
2. Replace OpenBug later after Huyentry gets a manual feedback endpoint.

Recommended first step is option 1.

Install or alias `@huyentry/vue` and `@huyentry/js`, then initialize in each `src/main.ts`:

```ts
import { huyentryPlugin } from '@huyentry/vue';

app.use(huyentryPlugin, {
  dsn: import.meta.env.VITE_HUYENTRY_DSN,
  environment: import.meta.env.VITE_HUYENTRY_ENVIRONMENT || import.meta.env.MODE,
  release: import.meta.env.VITE_HUYENTRY_RELEASE,
  vue: { logErrors: true },
});
```

Useful app-specific tags can be set with the raw client after plugin setup, or added later by extending the Vue plugin:

- `app = arcadia-admin`
- `scope = ADMIN | USER`
- `tenant`
- `artist_uuid`
- `label_uuid`
- `route`

For `packages/widgets/src/components/widgets/bug-report-popover/BugReportPopover.vue`, do not replace `useOpenbug()` yet unless Huyentry adds a manual report/feedback API. Error monitoring and user bug reports are related, but they are not the same workflow.

## Rollout Order

Recommended order:

1. `lk-core/zamonolit`
2. `lk-clients/apps/arcadia-admin`
3. `lk-clients/apps/arcadia-frontend`
4. `lk-core/registration`
5. `lk-marketing`
6. `lk-support`
7. `lk-release-importer`
8. `lk-release-exporter`
9. `lk-core/document-renderer`
10. `lk-core/notifications`
11. `lk-core/telegram`, `compression`, `document-builder`

Reason: start with the main API and main UIs, then add noisy workers only after alert filters/throttles are tuned.

## Smoke Test Per Service

For every connected service:

1. Deploy with DSN only in staging/dev.
2. Trigger a controlled exception:
   - Spring: temporary endpoint or failing test message.
   - FastAPI: temporary protected debug route or local test.
   - Worker: one synthetic job message.
   - Frontend: temporary button throwing `new Error("Huyentry smoke")`.
3. Verify the issue appears in Huyentry under the expected project.
4. Verify tags:
   - `environment`
   - `release`
   - service/app name
   - job/request identifiers where relevant
5. Delete the temporary trigger.
6. Enable production alert rule only after one staging event is confirmed.

## Known Gaps Before Full Rollout

- SDK packages are local to this repo; publish them internally or consume by file/workspace dependency.
- Python SDK is synchronous and minimal. It is fine for first internal rollout, but FastAPI/Celery integration helpers would reduce repeated code.
- Java SDK captures MVC exceptions automatically, but worker/listener context still needs manual wrappers.
- Browser source maps should be wired later for readable frontend stack traces.
- Huyentry does not yet have a manual user feedback endpoint, so OpenBug-style bug report widgets should stay as-is for now.
