import { Elysia } from 'elysia';
import { cors } from '@elysiajs/cors';
import { bootstrapSuperadmin, validateSession } from './services/auth';
import { initClickhouse } from './db/clickhouse';
import { initMinio } from './db/minio';
import { getRabbitMQChannel } from './db/rabbitmq';
import { authRoutes } from './routes/auth';
import { ingestRoutes } from './routes/ingest';
import { projectRoutes } from './routes/projects';
import { issueRoutes } from './routes/issues';
import { alertRoutes } from './routes/alerts';
import { addWsClient, removeWsClient, getClientCount } from './wsBroadcaster';
import { sourcemapRoutes } from './routes/sourcemaps';
import { analyticsRoutes } from './routes/analytics';
import { settingsRoutes } from './routes/settings';
import { oidcRoutes } from './routes/oidc';
import { startEventOutboxPublisher, stopEventOutboxPublisher } from './services/outbox';

const INGEST_PORT = parseInt(process.env.INGEST_PORT || '3000');
const API_PORT = parseInt(process.env.API_PORT || '3001');

// ── Query API (port 3001) ──
const queryApp = new Elysia()
  .use(cors({ origin: true, credentials: true }))
  .use(authRoutes)
  .use(projectRoutes)
  .use(issueRoutes)
  .use(alertRoutes)
  .ws('/ws', {
    async open(ws) {
      // Extract JWT token from query parameter (?token=xxx)
      try {
        const url = new URL(ws.data.request.url);
        const token = url.searchParams.get('token');
        if (!token) {
          ws.close(1008, 'Missing token');
          return;
        }
        const user = await validateSession(token);
        if (!user) {
          ws.close(1008, 'Invalid or expired token');
          return;
        }
        // Store user info on the ws instance for potential future use
        (ws as any)._user = user;
        addWsClient(ws);
        console.log(`[ws] Client connected (user: ${user.email}, total: ${getClientCount()})`);
      } catch (err) {
        ws.close(1011, 'Authentication error');
      }
    },
    close(ws) {
      removeWsClient(ws);
    },
  })
  .use(sourcemapRoutes)
  .use(analyticsRoutes)
  .use(settingsRoutes)
  .use(oidcRoutes)
  .get('/api/health', () => ({ status: 'ok', service: 'query-api', timestamp: new Date().toISOString() }));

// ── Ingestion API (port 3000) ──
const ingestApp = new Elysia()
  .use(cors({ origin: true, credentials: true }))
  .use(ingestRoutes)
  .get('/api/health', () => ({ status: 'ok', service: 'ingest-api', timestamp: new Date().toISOString() }));

// ── Bootstrap ──
async function bootstrap() {
  console.log('[huyentry] Starting services...');

  // Initialize infrastructure
  try {
    await initClickhouse();
    console.log('[huyentry] ClickHouse initialized');
  } catch (err) {
    console.warn('[huyentry] ClickHouse init failed (will retry on use):', (err as Error).message);
  }

  try {
    await initMinio();
    console.log('[huyentry] MinIO initialized');
  } catch (err) {
    console.warn('[huyentry] MinIO init failed:', (err as Error).message);
  }

  try {
    await getRabbitMQChannel();
    console.log('[huyentry] RabbitMQ connected');
  } catch (err) {
    console.warn('[huyentry] RabbitMQ init failed:', (err as Error).message);
  }

  // Bootstrap superadmin
  await bootstrapSuperadmin();
  startEventOutboxPublisher();

  // Start servers
  const ingestServer = ingestApp.listen({ port: INGEST_PORT, hostname: '0.0.0.0' });
  console.log(`[huyentry] Ingestion API running on http://0.0.0.0:${INGEST_PORT}`);

  const queryServer = queryApp.listen({ port: API_PORT, hostname: '0.0.0.0' });
  console.log(`[huyentry] Query API running on http://0.0.0.0:${API_PORT}`);

  // Graceful shutdown
  const shutdown = async () => {
    console.log('[huyentry] Shutting down...');
    ingestServer.stop();
    queryServer.stop();
    await stopEventOutboxPublisher();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[huyentry] Fatal error:', err);
  process.exit(1);
});
