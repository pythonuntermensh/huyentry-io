package com.huyentry.sdk;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Huyentry.io SDK for Java / Spring Boot.
 *
 * <pre>
 * Huyentry.init(dsn -> dsn.dsn("https://<key>@<host>/api/ingest/<key>")
 *     .environment("production")
 *     .build());
 *
 * Huyentry.captureException(new RuntimeException("oops"));
 * </pre>
 */
public final class Huyentry {

    private static volatile HuyentryClient instance;
    private static final Object lock = new Object();

    public static DSNBuilder init() {
        return new DSNBuilder();
    }

    public static HuyentryClient getInstance() {
        return instance;
    }

    public static void captureException(Throwable error) {
        if (instance != null) instance.captureException(error);
    }

    public static void captureMessage(String message) {
        if (instance != null) instance.captureMessage(message);
    }

    public static void addBreadcrumb(String category, String message) {
        if (instance != null) instance.addBreadcrumb(category, message);
    }

    public static class DSNBuilder {
        private String dsn;
        private String environment = "production";
        private String release;
        private int maxBreadcrumbs = 100;

        public DSNBuilder dsn(String dsn) { this.dsn = dsn; return this; }
        public DSNBuilder environment(String env) { this.environment = env; return this; }
        public DSNBuilder release(String release) { this.release = release; return this; }
        public DSNBuilder maxBreadcrumbs(int max) { this.maxBreadcrumbs = max; return this; }

        public HuyentryClient build() {
            synchronized (lock) {
                instance = new HuyentryClient(dsn, environment, release, maxBreadcrumbs);
                return instance;
            }
        }
    }

    public static class HuyentryClient {
        private final String ingestUrl;
        private final String environment;
        private final String release;
        private final int maxBreadcrumbs;
        private final ConcurrentLinkedDeque<Breadcrumb> breadcrumbs = new ConcurrentLinkedDeque<>();
        private final ExecutorService executor = Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, "huyentry-sender");
            t.setDaemon(true);
            return t;
        });
        private final Map<String, String> tags = new ConcurrentHashMap<>();
        private Map<String, String> user;

        HuyentryClient(String dsn, String environment, String release, int maxBreadcrumbs) {
            this.environment = environment;
            this.release = release;
            this.maxBreadcrumbs = maxBreadcrumbs;

            if (dsn != null && dsn.contains("@")) {
                String proto = dsn.contains("://") ? dsn.split("://")[0] : "https";
                String hostAndPath = dsn.split("@")[1];
                this.ingestUrl = proto + "://" + hostAndPath;
            } else {
                this.ingestUrl = dsn;
            }
        }

        public String captureException(Throwable error) {
            return captureException(error, "generic", null);
        }

        public String captureException(Throwable error, String mechanism, Map<String, String> extraTags) {
            String eventId = UUID.randomUUID().toString();

            Map<String, Object> event = new LinkedHashMap<>();
            event.put("event_id", eventId);
            event.put("timestamp", Instant.now().toString());
            event.put("environment", environment);
            event.put("release", release);

            // Exception
            Map<String, Object> exception = new LinkedHashMap<>();
            List<Map<String, Object>> values = new ArrayList<>();
            Map<String, Object> value = new LinkedHashMap<>();
            value.put("type", error.getClass().getName());
            value.put("value", error.getMessage() != null ? error.getMessage() : error.getClass().getSimpleName());

            Map<String, Object> mechanismObj = new LinkedHashMap<>();
            mechanismObj.put("type", mechanism);
            value.put("mechanism", mechanismObj);

            // Stack trace
            value.put("stacktrace", new LinkedHashMap<String, Object>() {{
                put("frames", parseStackTrace(error));
            }});

            values.add(value);
            exception.put("values", values);
            event.put("exception", exception);

            // Breadcrumbs
            event.put("breadcrumbs", new ArrayList<>(breadcrumbs));

            // Tags
            Map<String, String> allTags = new HashMap<>(tags);
            if (extraTags != null) allTags.putAll(extraTags);
            event.put("tags", allTags);

            // User
            if (user != null) event.put("user", user);

            // SDK
            Map<String, String> sdk = new LinkedHashMap<>();
            sdk.put("name", "huyentry.spring-boot");
            sdk.put("version", "0.1.0");
            event.put("sdk", sdk);

            sendAsync(event);
            return eventId;
        }

        public String captureMessage(String message) {
            return captureException(new RuntimeException(message), "captureMessage", null);
        }

        public void addBreadcrumb(String category, String message) {
            Breadcrumb bc = new Breadcrumb();
            bc.timestamp = Instant.now().toString();
            bc.category = category;
            bc.message = message;
            bc.level = "info";
            breadcrumbs.addLast(bc);
            while (breadcrumbs.size() > maxBreadcrumbs) {
                breadcrumbs.pollFirst();
            }
        }

        public void setUser(String id, String email) {
            this.user = new LinkedHashMap<>();
            this.user.put("id", id);
            this.user.put("email", email);
        }

        public void setTag(String key, String value) {
            this.tags.put(key, value);
        }

        private List<Map<String, Object>> parseStackTrace(Throwable error) {
            List<Map<String, Object>> frames = new ArrayList<>();
            StackTraceElement[] elements = error.getStackTrace();
            int limit = Math.min(elements.length, 50);

            for (int i = 0; i < limit; i++) {
                StackTraceElement el = elements[i];
                Map<String, Object> frame = new LinkedHashMap<>();
                frame.put("filename", el.getFileName());
                frame.put("function", el.getClassName() + "." + el.getMethodName());
                frame.put("lineno", el.getLineNumber());
                frames.add(frame);
            }
            return frames;
        }

        private void sendAsync(Map<String, Object> event) {
            executor.submit(() -> {
                try {
                    String json = toJson(event);
                    java.net.URI uri = java.net.URI.create(ingestUrl);
                    java.net.http.HttpClient client = java.net.http.HttpClient.newHttpClient();
                    java.net.http.HttpRequest request = java.net.http.HttpRequest.newBuilder()
                            .uri(uri)
                            .header("Content-Type", "application/json")
                            .POST(java.net.http.HttpRequest.BodyPublishers.ofString(json))
                            .timeout(java.time.Duration.ofSeconds(5))
                            .build();
                    client.send(request, java.net.http.HttpResponse.BodyHandlers.discarding());
                } catch (Exception ignored) {
                    // Silently fail
                }
            });
        }

        // Simple JSON builder (no Jackson dependency required)
        private static String toJson(Map<String, Object> map) {
            StringBuilder sb = new StringBuilder("{");
            AtomicInteger count = new AtomicInteger(0);
            map.forEach((k, v) -> {
                if (count.getAndIncrement() > 0) sb.append(",");
                sb.append("\"").append(escape(k)).append("\":");
                appendValue(sb, v);
            });
            sb.append("}");
            return sb.toString();
        }

        @SuppressWarnings("unchecked")
        private static void appendValue(StringBuilder sb, Object v) {
            if (v == null) { sb.append("null"); }
            else if (v instanceof String) { sb.append("\"").append(escape((String) v)).append("\""); }
            else if (v instanceof Number || v instanceof Boolean) { sb.append(v); }
            else if (v instanceof Map) {
                sb.append("{");
                AtomicInteger count = new AtomicInteger(0);
                ((Map<String, Object>) v).forEach((k2, v2) -> {
                    if (count.getAndIncrement() > 0) sb.append(",");
                    sb.append("\"").append(escape(k2)).append("\":");
                    appendValue(sb, v2);
                });
                sb.append("}");
            } else if (v instanceof List) {
                sb.append("[");
                AtomicInteger count = new AtomicInteger(0);
                ((List<Object>) v).forEach(item -> {
                    if (count.getAndIncrement() > 0) sb.append(",");
                    appendValue(sb, item);
                });
                sb.append("]");
            }
        }

        private static String escape(String s) {
            return s.replace("\\", "\\\\")
                    .replace("\"", "\\\"")
                    .replace("\n", "\\n")
                    .replace("\r", "\\r")
                    .replace("\t", "\\t");
        }
    }

    static class Breadcrumb {
        String timestamp;
        String category;
        String message;
        String level;
    }
}
