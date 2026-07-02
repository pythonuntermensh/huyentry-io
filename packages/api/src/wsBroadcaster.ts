// WebSocket broadcaster — shared state between ingest and query API
// Both run in the same Bun process, so module-level singletons work.

interface WsClient {
  send(data: string): void;
  readyState: number;
}

const clients = new Set<WsClient>();

export function addWsClient(ws: WsClient): void {
  clients.add(ws);
}

export function removeWsClient(ws: WsClient): void {
  clients.delete(ws);
}

export function broadcast(data: Record<string, unknown>): void {
  const message = JSON.stringify(data);
  for (const ws of clients) {
    try {
      if (ws.readyState === 1) { // WebSocket.OPEN
        ws.send(message);
      }
    } catch {
      // Connection might already be dead — will be cleaned up on close
    }
  }
}

export function getClientCount(): number {
  return clients.size;
}
