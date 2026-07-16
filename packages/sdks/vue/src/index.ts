// @huyentry/vue — Vue 3 / Nuxt 3 SDK plugin
import { Huyentry, browserBreadcrumbsIntegration, type HuyentryOptions } from '@huyentry/js';
import { inject, type App, type Plugin } from 'vue';

export interface VueHuyentryOptions extends HuyentryOptions {
  vue?: {
    trackComponents?: boolean;
    trackProps?: boolean;
    logErrors?: boolean;
  };
}

declare module 'vue' {
  interface ComponentCustomProperties {
    $huyentry: Huyentry;
  }
}

export const huyentryPlugin: Plugin = {
  install(app: App, options: VueHuyentryOptions) {
    const huyentry = new Huyentry({
      ...options,
      integrations: [
        browserBreadcrumbsIntegration(),
        ...(options.integrations || []),
      ],
    });

    // Global property
    app.config.globalProperties.$huyentry = huyentry;

    // Provide for Composition API
    app.provide('huyentry', huyentry);

    // Vue error handler
    if (options.vue?.logErrors !== false) {
      const originalErrorHandler = app.config.errorHandler;
      app.config.errorHandler = (err, instance, info) => {
        huyentry.captureException(err as Error, {
          mechanism: 'vue',
          tags: {
            component: instance?.$options?.name || instance?.$.type?.__name || 'anonymous',
            info,
          },
        });
        if (originalErrorHandler) {
          originalErrorHandler(err, instance, info);
        }
      };
    }
  },
};

// Composition API composable
export function useHuyentry(): Huyentry | null {
  return inject<Huyentry | null>('huyentry', null);
}

export { Huyentry };
export default huyentryPlugin;
