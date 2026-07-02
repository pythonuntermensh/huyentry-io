// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  devtools: { enabled: true },
  compatibilityDate: '2026-07-02',
  modules: ['@nuxtjs/tailwindcss', '@pinia/nuxt', '@nuxt/icon'],
  css: ['~/assets/css/main.css'],
  runtimeConfig: {
    public: {
      apiUrl: process.env.NUXT_PUBLIC_API_URL || process.env.API_URL || 'http://127.0.0.1:3001',
      ingestUrl: process.env.NUXT_PUBLIC_INGEST_URL || process.env.INGEST_URL || 'http://127.0.0.1:3000',
      oidcProviderName: process.env.NUXT_PUBLIC_OIDC_PROVIDER_NAME || process.env.OIDC_PROVIDER_NAME || 'Keycloak',
      oidcIssuer: process.env.NUXT_PUBLIC_OIDC_ISSUER || process.env.OIDC_ISSUER_PUBLIC || 'http://localhost:8082/realms/huyentry',
      oidcClientId: process.env.NUXT_PUBLIC_OIDC_CLIENT_ID || process.env.OIDC_CLIENT_ID || 'huyentry-web',
    },
  },
  app: {
    head: {
      title: 'Huyentry.io — Error Monitoring',
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      ],
      link: [
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap' },
      ],
    },
  },
});
