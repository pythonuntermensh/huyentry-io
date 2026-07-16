package com.huyentry.sdk;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Function;
import java.util.regex.Pattern;
import java.util.regex.Matcher;

/** Huyentry Java/Spring SDK. */
public final class Huyentry {
    private static volatile HuyentryClient instance;
    private static final Object LOCK = new Object();

    private Huyentry() {}

    public static DSNBuilder init() { return new DSNBuilder(); }
    public static HuyentryClient getInstance() { return instance; }
    public static void captureException(Throwable error) { if (instance != null) instance.captureException(error); }
    public static void captureMessage(String message) { if (instance != null) instance.captureMessage(message); }
    public static void addBreadcrumb(String category, String message) { if (instance != null) instance.addBreadcrumb(category, message); }
    public static boolean flush(Duration timeout) { return instance == null || instance.flush(timeout); }
    public static boolean shutdown(Duration timeout) { return instance == null || instance.shutdown(timeout); }

    public static final class DSNBuilder {
        private String dsn;
        private boolean enabled = true;
        private String environment = "production";
        private String release;
        private String service;
        private String component;
        private int maxBreadcrumbs = 100;
        private int maxQueueSize = 100;
        private Duration timeout = Duration.ofSeconds(2);
        private int retries = 2;
        private Function<Map<String, Object>, Map<String, Object>> beforeSend;

        public DSNBuilder dsn(String value) { dsn = value; return this; }
        public DSNBuilder enabled(boolean value) { enabled = value; return this; }
        public DSNBuilder environment(String value) { environment = value; return this; }
        public DSNBuilder release(String value) { release = value; return this; }
        public DSNBuilder service(String value) { service = value; return this; }
        public DSNBuilder component(String value) { component = value; return this; }
        public DSNBuilder maxBreadcrumbs(int value) { maxBreadcrumbs = value; return this; }
        public DSNBuilder maxQueueSize(int value) { maxQueueSize = value; return this; }
        public DSNBuilder timeout(Duration value) { timeout = value; return this; }
        public DSNBuilder retries(int value) { retries = value; return this; }
        public DSNBuilder beforeSend(Function<Map<String, Object>, Map<String, Object>> value) { beforeSend = value; return this; }

        public HuyentryClient build() {
            synchronized (LOCK) {
                if (instance == null) {
                    instance = new HuyentryClient(this);
                }
                return instance;
            }
        }
    }

    public static final class Scope {
        private Map<String, String> user;
        private final Map<String, String> tags = new LinkedHashMap<>();
        private final Map<String, Object> contexts = new LinkedHashMap<>();
        private final Map<String, Object> extra = new LinkedHashMap<>();
        private final Deque<Map<String, Object>> breadcrumbs = new ArrayDeque<>();

        private Scope copy() {
            Scope copy = new Scope();
            copy.user = user == null ? null : new LinkedHashMap<>(user);
            copy.tags.putAll(tags);
            copy.contexts.putAll(contexts);
            copy.extra.putAll(extra);
            for (Map<String, Object> breadcrumb : breadcrumbs) copy.breadcrumbs.add(new LinkedHashMap<>(breadcrumb));
            return copy;
        }
    }

    @FunctionalInterface
    public interface ScopeToken extends AutoCloseable {
        @Override void close();
    }

    public static final class HuyentryClient implements AutoCloseable {
        private static final Pattern SENSITIVE_KEY = Pattern.compile(
                "(^|[_-])(authorization|cookie|password|secret|token|api[_-]?key|dsn|private[_-]?key|body|payload|document|attachment|prompt|response|email|phone)([_-]|$)",
                Pattern.CASE_INSENSITIVE);
        private static final Pattern EMAIL = Pattern.compile("\\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}\\b", Pattern.CASE_INSENSITIVE);
        private static final Pattern BEARER = Pattern.compile("\\bBearer\\s+[A-Za-z0-9._~+/=-]+", Pattern.CASE_INSENSITIVE);
        private static final Pattern PHONE = Pattern.compile("(?<![:\\d])\\+?(?:\\d[\\s().-]*){9,}\\d(?!\\d)");
        private static final Pattern URL = Pattern.compile("https?://[^\\s\\\"'<>]+", Pattern.CASE_INSENSITIVE);

        private final String ingestUrl;
        private final boolean enabled;
        private final String environment;
        private final String release;
        private final String service;
        private final String component;
        private final int maxBreadcrumbs;
        private final Duration timeout;
        private final int retries;
        private final Function<Map<String, Object>, Map<String, Object>> beforeSend;
        private final Scope baseScope = new Scope();
        private final ThreadLocal<Scope> scopes = ThreadLocal.withInitial(baseScope::copy);
        private final ThreadLocal<Boolean> capturing = ThreadLocal.withInitial(() -> false);
        private final ThreadPoolExecutor executor;
        private final HttpClient httpClient;
        private final AtomicLong droppedEvents = new AtomicLong();
        private volatile boolean closed;

        private HuyentryClient(DSNBuilder options) {
            ingestUrl = parseDsn(options.dsn);
            enabled = options.enabled && ingestUrl != null && !ingestUrl.isBlank();
            environment = options.environment;
            release = options.release;
            service = options.service;
            component = options.component;
            maxBreadcrumbs = Math.max(1, options.maxBreadcrumbs);
            timeout = options.timeout == null ? Duration.ofSeconds(2) : options.timeout;
            retries = Math.max(0, options.retries);
            beforeSend = options.beforeSend;
            executor = new ThreadPoolExecutor(
                    1, 1, 0L, TimeUnit.MILLISECONDS,
                    new ArrayBlockingQueue<>(Math.max(1, options.maxQueueSize)),
                    runnable -> {
                        Thread thread = new Thread(runnable, "huyentry-sender");
                        thread.setDaemon(true);
                        return thread;
                    },
                    (runnable, ignored) -> droppedEvents.incrementAndGet());
            httpClient = HttpClient.newBuilder().connectTimeout(timeout).build();
        }

        public ScopeToken pushScope() {
            Scope previous = scopes.get();
            scopes.set(previous.copy());
            return () -> scopes.set(previous);
        }

        public <T> T withScope(Callable<T> callback) throws Exception {
            try (ScopeToken ignored = pushScope()) {
                return callback.call();
            }
        }

        public String captureException(Throwable error) {
            return captureException(error, "manual", true, "error", null, null, null, null, null);
        }

        public String captureException(Throwable error, String mechanism, Map<String, String> extraTags) {
            return captureException(error, mechanism, true, "error", extraTags, null, null, null, null);
        }

        public String captureException(
                Throwable error,
                String mechanism,
                boolean handled,
                String level,
                Map<String, String> extraTags,
                Map<String, Object> extraContexts,
                Map<String, Object> extra,
                List<String> fingerprint) {
            return captureException(error, mechanism, handled, level, extraTags, extraContexts, extra, fingerprint, null);
        }

        private String captureException(
                Throwable error,
                String mechanism,
                boolean handled,
                String level,
                Map<String, String> extraTags,
                Map<String, Object> extraContexts,
                Map<String, Object> extra,
                List<String> fingerprint,
                String message) {
            String eventId = UUID.randomUUID().toString();
            if (!enabled || closed || error == null) return eventId;
            if (capturing.get()) {
                droppedEvents.incrementAndGet();
                return eventId;
            }

            capturing.set(true);
            try {
                Scope scope = scopes.get();
                Map<String, Object> event = new LinkedHashMap<>();
                event.put("schema_version", "0.2");
                event.put("event_id", eventId);
                event.put("timestamp", Instant.now().toString());
                event.put("environment", environment);
                event.put("release", release);
                event.put("service", service);
                event.put("component", component);
                event.put("level", level);
                event.put("handled", handled);
                event.put("mechanism", mechanism);
                event.put("message", message);
                event.put("fingerprint", fingerprint);

                Map<String, Object> value = new LinkedHashMap<>();
                value.put("type", error.getClass().getName());
                value.put("value", error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage());
                value.put("mechanism", Map.of("type", mechanism, "handled", handled));
                value.put("stacktrace", Map.of("frames", parseStackTrace(error)));
                event.put("exception", Map.of("values", List.of(value)));
                event.put("breadcrumbs", new ArrayList<>(scope.breadcrumbs));

                Map<String, String> tags = new LinkedHashMap<>(scope.tags);
                if (extraTags != null) tags.putAll(extraTags);
                event.put("tags", tags);
                event.put("user", scope.user);
                Map<String, Object> contexts = new LinkedHashMap<>(scope.contexts);
                if (extraContexts != null) contexts.putAll(extraContexts);
                event.put("contexts", contexts);
                Map<String, Object> extras = new LinkedHashMap<>(scope.extra);
                if (extra != null) extras.putAll(extra);
                event.put("extra", extras);
                event.put("sdk", Map.of("name", "huyentry.spring-boot", "version", "0.2.1"));
                event.values().removeIf(Objects::isNull);

                Map<String, Object> finalEvent = scrubMap(event);
                try {
                    if (beforeSend != null) finalEvent = beforeSend.apply(finalEvent);
                    if (finalEvent != null) finalEvent = scrubMap(finalEvent);
                } catch (RuntimeException ignored) {
                    finalEvent = null;
                }
                if (finalEvent != null) sendAsync(finalEvent);
            } finally {
                capturing.remove();
            }
            return eventId;
        }

        public String captureMessage(String message) { return captureMessage(message, "info"); }
        public String captureMessage(String message, String level) {
            return captureException(new RuntimeException(message), "captureMessage", true, level, null, null, null, null, message);
        }

        public void addBreadcrumb(String category, String message) {
            Scope scope = scopes.get();
            Map<String, Object> breadcrumb = new LinkedHashMap<>();
            breadcrumb.put("timestamp", Instant.now().toString());
            breadcrumb.put("category", category);
            breadcrumb.put("message", message);
            breadcrumb.put("level", "info");
            scope.breadcrumbs.addLast(scrubMap(breadcrumb));
            while (scope.breadcrumbs.size() > maxBreadcrumbs) scope.breadcrumbs.pollFirst();
        }

        public void setUser(String id) { scopes.get().user = id == null ? null : Map.of("id", id); }
        public void setUser(String id, String ignoredEmail) { setUser(id); }
        public void setTag(String key, String value) { scopes.get().tags.put(key, String.valueOf(scrub(value, key, 0))); }
        public void setTags(Map<String, String> tags) { tags.forEach(this::setTag); }
        public void setContext(String key, Object value) { scopes.get().contexts.put(key, scrub(value, key, 0)); }
        public void setExtra(String key, Object value) { scopes.get().extra.put(key, scrub(value, key, 0)); }
        public long getDroppedEventCount() { return droppedEvents.get(); }

        public boolean flush(Duration requestedTimeout) {
            long deadline = System.nanoTime() + Math.max(0, requestedTimeout.toNanos());
            while (executor.getActiveCount() > 0 || !executor.getQueue().isEmpty()) {
                if (System.nanoTime() >= deadline) return false;
                try {
                    Thread.sleep(10);
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    return false;
                }
            }
            return true;
        }

        public boolean shutdown(Duration requestedTimeout) {
            closed = true;
            boolean flushed = flush(requestedTimeout);
            executor.shutdownNow();
            scopes.remove();
            capturing.remove();
            return flushed;
        }

        @Override public void close() { shutdown(Duration.ofSeconds(2)); }

        private void sendAsync(Map<String, Object> event) {
            try {
                executor.execute(() -> send(event));
            } catch (RejectedExecutionException ignored) {
                droppedEvents.incrementAndGet();
            }
        }

        private void send(Map<String, Object> event) {
            String json = toJson(event);
            for (int attempt = 0; attempt <= retries; attempt++) {
                try {
                    HttpRequest request = HttpRequest.newBuilder(URI.create(ingestUrl))
                            .header("Content-Type", "application/json")
                            .POST(HttpRequest.BodyPublishers.ofString(json))
                            .timeout(timeout)
                            .build();
                    HttpResponse<Void> response = httpClient.send(request, HttpResponse.BodyHandlers.discarding());
                    if (response.statusCode() != 429 && response.statusCode() < 500) return;
                } catch (Exception ignored) {
                    if (Thread.currentThread().isInterrupted()) return;
                }
                if (attempt < retries) {
                    try {
                        Thread.sleep(Math.min(5_000, 100L << attempt));
                    } catch (InterruptedException interrupted) {
                        Thread.currentThread().interrupt();
                        return;
                    }
                }
            }
        }

        private static String parseDsn(String dsn) {
            if (dsn == null || dsn.isBlank()) return "";
            int scheme = dsn.indexOf("://");
            int at = dsn.indexOf('@');
            return scheme > 0 && at > scheme ? dsn.substring(0, scheme + 3) + dsn.substring(at + 1) : dsn;
        }

        private static List<Map<String, Object>> parseStackTrace(Throwable error) {
            List<Map<String, Object>> frames = new ArrayList<>();
            for (StackTraceElement element : Arrays.stream(error.getStackTrace()).limit(50).toList()) {
                Map<String, Object> frame = new LinkedHashMap<>();
                frame.put("filename", element.getFileName());
                frame.put("function", element.getClassName() + "." + element.getMethodName());
                frame.put("lineno", element.getLineNumber());
                frames.add(frame);
            }
            return frames;
        }

        @SuppressWarnings("unchecked")
        private static Object scrub(Object value, String key, int depth) {
            if (SENSITIVE_KEY.matcher(key).find()) return "[Filtered]";
            if (depth > 10) return "[Truncated]";
            if (value instanceof String text) {
                String bounded = text.substring(0, Math.min(4096, text.length()));
                String cleaned = URL.matcher(bounded).replaceAll(match -> Matcher.quoteReplacement(stripUrlSecrets(match.group())));
                cleaned = BEARER.matcher(cleaned).replaceAll("[Filtered]");
                cleaned = EMAIL.matcher(cleaned).replaceAll("[Filtered]");
                return PHONE.matcher(cleaned).replaceAll("[Filtered]");
            }
            if (value instanceof Map<?, ?> map) {
                Map<String, Object> result = new LinkedHashMap<>();
                int count = 0;
                for (Map.Entry<?, ?> entry : map.entrySet()) {
                    if (count++ >= 100) break;
                    String childKey = String.valueOf(entry.getKey());
                    result.put(childKey.substring(0, Math.min(100, childKey.length())), scrub(entry.getValue(), childKey, depth + 1));
                }
                return result;
            }
            if (value instanceof Collection<?> collection) {
                List<Object> result = new ArrayList<>();
                for (Object item : collection) {
                    if (result.size() >= 100) break;
                    result.add(scrub(item, key, depth + 1));
                }
                return result;
            }
            return value;
        }

        @SuppressWarnings("unchecked")
        private static Map<String, Object> scrubMap(Map<String, ?> value) {
            return (Map<String, Object>) scrub(value, "", 0);
        }

        private static String stripUrlSecrets(String value) {
            int query = value.indexOf('?');
            int fragment = value.indexOf('#');
            int end = query < 0 ? fragment : fragment < 0 ? query : Math.min(query, fragment);
            return end < 0 ? value : value.substring(0, end);
        }

        private static String toJson(Map<String, Object> map) {
            StringBuilder json = new StringBuilder();
            appendValue(json, map);
            return json.toString();
        }

        private static void appendValue(StringBuilder json, Object value) {
            if (value == null) json.append("null");
            else if (value instanceof String text) json.append('"').append(escape(text)).append('"');
            else if (value instanceof Number || value instanceof Boolean) json.append(value);
            else if (value instanceof Map<?, ?> map) {
                json.append('{');
                boolean first = true;
                for (Map.Entry<?, ?> entry : map.entrySet()) {
                    if (!first) json.append(',');
                    first = false;
                    json.append('"').append(escape(String.valueOf(entry.getKey()))).append("\":");
                    appendValue(json, entry.getValue());
                }
                json.append('}');
            } else if (value instanceof Collection<?> collection) {
                json.append('[');
                boolean first = true;
                for (Object item : collection) {
                    if (!first) json.append(',');
                    first = false;
                    appendValue(json, item);
                }
                json.append(']');
            } else json.append('"').append(escape(String.valueOf(value))).append('"');
        }

        private static String escape(String value) {
            return value.replace("\\", "\\\\").replace("\"", "\\\"")
                    .replace("\n", "\\n").replace("\r", "\\r").replace("\t", "\\t");
        }
    }
}
