package com.huyentry.sdk.autoconfigure;

import com.huyentry.sdk.Huyentry;
import com.huyentry.sdk.Huyentry.HuyentryClient;
import jakarta.servlet.*;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.web.ErrorResponse;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.event.EventListener;
import org.springframework.core.Ordered;
import org.springframework.web.servlet.HandlerExceptionResolver;
import org.springframework.web.servlet.ModelAndView;

import java.io.IOException;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

@Configuration
@ConditionalOnProperty(prefix = "huyentry", name = "dsn")
public class HuyentryAutoConfiguration {

    private static final Logger log = LoggerFactory.getLogger(HuyentryAutoConfiguration.class);

    @Value("${huyentry.dsn}")
    private String dsn;

    @Value("${huyentry.environment:production}")
    private String environment;

    @Value("${huyentry.release:#{null}}")
    private String release;

    @Value("${huyentry.enabled:false}")
    private boolean enabled;

    @Value("${huyentry.service:#{null}}")
    private String service;

    @Value("${huyentry.component:#{null}}")
    private String component;

    @Value("${huyentry.max-queue-size:100}")
    private int maxQueueSize;

    @Value("${huyentry.timeout-ms:2000}")
    private long timeoutMs;

    @Bean(destroyMethod = "close")
    public HuyentryClient huyentryClient() {
        log.info("[huyentry] Initializing SDK for environment: {}", environment);
        return Huyentry.init()
                .dsn(dsn)
                .enabled(enabled)
                .environment(environment)
                .release(release)
                .service(service)
                .component(component)
                .maxQueueSize(maxQueueSize)
                .timeout(Duration.ofMillis(timeoutMs))
                .build();
    }

    /**
     * Global exception handler — captures all unhandled Spring MVC exceptions.
     */
    @Bean
    public HandlerExceptionResolver huyentryExceptionResolver(HuyentryClient client) {
        return (request, response, handler, ex) -> {
            if (request.getAttribute("huyentry.captured") != null) return null;
            if (ex instanceof ErrorResponse expected && expected.getStatusCode().value() < 500) return null;
            request.setAttribute("huyentry.captured", Boolean.TRUE);
            client.captureException(ex, "http.middleware", false, "error", null, null, null, null);
            return null; // let default handler process
        };
    }

    /**
     * Servlet filter — adds request breadcrumbs.
     */
    @Bean
    public FilterRegistrationBean<HuyentryRequestFilter> huyentryFilter(HuyentryClient client) {
        FilterRegistrationBean<HuyentryRequestFilter> bean = new FilterRegistrationBean<>();
        bean.setFilter(new HuyentryRequestFilter(client));
        bean.addUrlPatterns("/*");
        bean.setOrder(Ordered.HIGHEST_PRECEDENCE);
        return bean;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void onReady() {
        log.info("[huyentry] SDK initialized successfully");
    }

    public static class HuyentryRequestFilter implements Filter {
        private final HuyentryClient client;

        public HuyentryRequestFilter(HuyentryClient client) {
            this.client = client;
        }

        @Override
        public void doFilter(ServletRequest request, ServletResponse response, FilterChain chain)
                throws IOException, ServletException {
            try (Huyentry.ScopeToken ignored = client.pushScope()) {
                if (request instanceof HttpServletRequest http) {
                    client.setTag("method", http.getMethod());
                    Map<String, Object> context = new LinkedHashMap<>();
                    context.put("method", http.getMethod());
                    context.put("id", http.getHeader("X-Request-Id"));
                    context.put("correlation_id", http.getHeader("X-Correlation-Id"));
                    client.setContext("request", context);
                    client.addBreadcrumb("http", http.getMethod());
                }
                chain.doFilter(request, response);
            }
        }
    }
}
