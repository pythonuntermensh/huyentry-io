<template>
  <NuxtLayout>
    <div class="p-6 space-y-6">
      <h1 class="text-2xl font-bold text-text">Integrations</h1>
      <div class="card-3d text-center py-12">
        <p class="text-text-dim text-sm">Webhooks, MCP server, and third-party integrations coming soon.</p>
      </div>
    </div>
  </NuxtLayout>
</template>

<script setup lang="ts">
definePageMeta({ middleware: 'auth' });
</script>
