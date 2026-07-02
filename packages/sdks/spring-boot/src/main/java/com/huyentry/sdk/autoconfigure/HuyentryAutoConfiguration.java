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
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.event.EventListener;
import org.springframework.core.Ordered;
import org.springframework.web.servlet.HandlerExceptionResolver;
import org.springframework.web.servlet.ModelAndView;

import java.io.IOException;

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

    @Bean
    public HuyentryClient huyentryClient() {
        log.info("[huyentry] Initializing SDK for environment: {}", environment);
        return Huyentry.init()
                .dsn(dsn)
                .environment(environment)
                .release(release)
                .build();
    }

    /**
     * Global exception handler — captures all unhandled Spring MVC exceptions.
     */
    @Bean
    public HandlerExceptionResolver huyentryExceptionResolver(HuyentryClient client) {
        return (request, response, handler, ex) -> {
            client.captureException(ex, "spring_mvc", null);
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
            if (request instanceof HttpServletRequest http) {
                client.addBreadcrumb("http", http.getMethod() + " " + http.getRequestURI());
            }
            try {
                chain.doFilter(request, response);
            } catch (Exception e) {
                client.captureException(e, "filter", null);
                throw e;
            }
        }
    }
}
