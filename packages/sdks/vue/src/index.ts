// @huyentry/vue — Vue 3 / Nuxt 3 SDK plugin
import { Huyentry, browserBreadcrumbsIntegration, type HuyentryOptions } from '@huyentry/js';
import type { App, Plugin } from 'vue';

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

// Nuxt module
export default function huyentryNuxtModule(options: VueHuyentryOptions) {
  // Return Nuxt module definition
  return {
    name: '@huyentry/vue',
    hooks: {
      'app:created'(_nuxtApp: any) {
        // Will be fully implemented in Nuxt context
      },
    },
  };
}

// Composition API composable
export function useHuyentry(): Huyentry | null {
  try {
    const { inject } = require('vue');
    return inject('huyentry', null);
  } catch {
    return null;
  }
}

export { Huyentry };
