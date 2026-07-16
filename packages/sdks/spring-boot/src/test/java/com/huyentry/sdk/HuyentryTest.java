package com.huyentry.sdk;

import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;

class HuyentryTest {
    @Test
    void isolatesThreadScopesAndRedactsPii() throws Exception {
        List<Map<String, Object>> events = new CopyOnWriteArrayList<>();
        AtomicReference<Huyentry.HuyentryClient> clientRef = new AtomicReference<>();
        Huyentry.HuyentryClient client = Huyentry.init()
                .dsn("https://key@example.test/api/ingest/key")
                .service("test")
                .component("api")
                .beforeSend(event -> {
                    events.add(event);
                    clientRef.get().captureMessage("recursive");
                    return null;
                })
                .build();
        clientRef.set(client);

        Thread first = new Thread(() -> capture(client, "one"));
        Thread second = new Thread(() -> capture(client, "two"));
        first.start();
        second.start();
        first.join();
        second.join();

        assertEquals(2, events.size());
        assertEquals(List.of("one", "two"), events.stream()
                .map(event -> ((Map<?, ?>) event.get("user")).get("id").toString())
                .sorted().toList());
        assertFalse(events.toString().contains("person@example.test"));
        assertFalse(events.toString().contains("secret"));
        assertFalse(events.get(0).get("timestamp").toString().contains("[Filtered]"));
        assertFalse(events.get(0).containsKey("fingerprint"));
        Map<?, ?> exception = (Map<?, ?>) events.get(0).get("exception");
        List<?> values = (List<?>) exception.get("values");
        Map<?, ?> value = (Map<?, ?>) values.get(0);
        Map<?, ?> stacktrace = (Map<?, ?>) value.get("stacktrace");
        List<?> frames = (List<?>) stacktrace.get("frames");
        assertInstanceOf(Number.class, ((Map<?, ?>) frames.get(0)).get("lineno"));
        assertEquals(2, client.getDroppedEventCount());
        assertTrue(client.shutdown(Duration.ofSeconds(1)));
    }

    private static void capture(Huyentry.HuyentryClient client, String id) {
        try (Huyentry.ScopeToken ignored = client.pushScope()) {
            client.setUser(id);
            client.setContext("job", Map.of("id", id, "token", "secret"));
            client.captureMessage("failed for person@example.test", "warning");
        }
    }
}
