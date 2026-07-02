// Composable: Real-time WebSocket connection to Huyentry API
// Connects with JWT auth, listens for new_issue events, exposes reactive state.

export function useWebSocket() {
  const config = useRuntimeConfig();
  const auth = useAuthStore();

  const connected = ref(false);
  const lastEvent = ref<{ type: string; issue?: Record<string, unknown> } | null>(null);
  const reconnectAttempts = ref(0);

  let ws: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;

  function getWsUrl(): string {
    const apiUrl = config.public.apiUrl as string;
    // Derive WebSocket URL from HTTP API URL
    const wsUrl = apiUrl.replace(/^http/, 'ws');
    return `${wsUrl}/ws?token=${auth.token}`;
  }

  function connect() {
    if (destroyed || !auth.token) return;

    try {
      ws = new WebSocket(getWsUrl());

      ws.onopen = () => {
        connected.value = true;
        reconnectAttempts.value = 0;
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'new_issue') {
            lastEvent.value = data;
          }
        } catch {
          // Ignore malformed messages
        }
      };

      ws.onclose = () => {
        connected.value = false;
        ws = null;
        if (!destroyed) {
          scheduleReconnect();
        }
      };

      ws.onerror = () => {
        // onclose will fire after this, triggering reconnect
      };
    } catch {
      // Connection failed; retry later
      scheduleReconnect();
    }
  }

  function scheduleReconnect() {
    if (destroyed) return;
    const delay = Math.min(1000 * Math.pow(2, reconnectAttempts.value), 30000);
    reconnectAttempts.value++;
    reconnectTimer = setTimeout(connect, delay);
  }

  function disconnect() {
    destroyed = true;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (ws) {
      ws.close();
      ws = null;
    }
    connected.value = false;
    lastEvent.value = null;
  }

  // Auto-connect on creation
  connect();

  return {
    connected,
    lastEvent,
    disconnect,
  };
}
