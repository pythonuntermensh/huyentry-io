<template>
  <NuxtLayout>
    <div class="page-shell" v-if="project">
      <NuxtLink to="/projects" class="text-sm text-text-muted hover:text-text inline-flex items-center gap-1">
        <Icon name="ph:arrow-left" /> Back to Projects
      </NuxtLink>

      <div class="page-header">
        <div>
          <div class="eyebrow">Project</div>
          <h1 class="mt-1 text-3xl font-bold tracking-tight text-text">{{ project.name }}</h1>
          <p class="mt-2 text-sm text-text-muted">{{ project.slug }}</p>
        </div>
        <div class="flex gap-2">
          <NuxtLink v-if="auth.isAdmin" :to="`/projects/${project.id}/settings`" class="btn-secondary btn-sm">
            <Icon name="ph:gear" /> Settings
          </NuxtLink>
          <button v-if="auth.isAdmin" @click="regenerateDsn" class="btn-secondary btn-sm">
            <Icon name="ph:key" /> Regenerate DSN
          </button>
        </div>
      </div>

      <!-- DSN Card -->
      <div class="card">
        <h3 class="text-sm font-semibold text-text mb-3">DSN (Data Source Name)</h3>
        <p class="text-xs text-text-muted mb-3">Use this in your SDK initialization to connect your app:</p>
        <div class="rounded-md border border-surface-hover bg-bg-dark p-3 font-mono text-xs text-text break-all">
          http://{{ project.dsnPublic }}@YOUR_HOST:3000/api/ingest/{{ project.dsnPublic }}
        </div>
      </div>

      <!-- Quick Stats -->
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div class="card">
          <div class="text-xs text-text-dim uppercase tracking-wider mb-1">Issues</div>
          <div class="text-2xl font-bold text-text">{{ stats.total }}</div>
        </div>
        <div class="card">
          <div class="text-xs text-text-dim uppercase tracking-wider mb-1">Unresolved</div>
          <div class="text-2xl font-bold text-error">{{ stats.unresolved }}</div>
        </div>
        <div class="card">
          <div class="text-xs text-text-dim uppercase tracking-wider mb-1">Resolved</div>
          <div class="text-2xl font-bold text-success">{{ stats.resolved }}</div>
        </div>
      </div>

      <!-- Platform info -->
      <div class="card">
        <h3 class="text-sm font-semibold text-text mb-3">Platform</h3>
        <div class="space-y-2 text-sm">
          <div class="flex justify-between"><span class="text-text-dim">Platform</span><span class="text-text">{{ project.platform || 'javascript' }}</span></div>
          <div class="flex justify-between"><span class="text-text-dim">Created</span><span class="text-text">{{ formatDate(project.createdAt) }}</span></div>
          <div class="flex justify-between"><span class="text-text-dim">Rate limit</span><span class="text-text">{{ project.rateLimitPerMin }} events/min</span></div>
        </div>
      </div>
    </div>
  </NuxtLayout>
</template>

<script setup lang="ts">
definePageMeta({ middleware: 'auth' });
const route = useRoute();
const config = useRuntimeConfig();
const auth = useAuthStore();

const project = ref<any>(null);
const stats = ref({ total: 0, unresolved: 0, resolved: 0 });

const formatDate = (d: string) => new Date(d).toLocaleString();

const fetchProject = async () => {
  try {
    const [projRes, statsRes] = await Promise.all([
      fetch(`${config.public.apiUrl}/api/projects/${route.params.id}`, {
        headers: { Authorization: `Bearer ${auth.token}` },
      }),
      fetch(`${config.public.apiUrl}/api/issues/stats/overview?projectId=${route.params.id}`, {
        headers: { Authorization: `Bearer ${auth.token}` },
      }),
    ]);
    if (projRes.ok) project.value = await projRes.json();
    if (statsRes.ok) {
      const data = await statsRes.json();
      stats.value = { total: data.unresolved + data.resolved + data.ignored + data.escalating, ...data };
    }
  } catch {}
};

const regenerateDsn = async () => {
  const res = await fetch(`${config.public.apiUrl}/api/projects/${route.params.id}/regenerate-dsn`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${auth.token}` },
  });
  if (res.ok) fetchProject();
};

onMounted(fetchProject);
</script>
