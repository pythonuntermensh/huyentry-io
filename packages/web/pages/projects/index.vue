<template>
  <NuxtLayout>
    <div class="page-shell">
      <div class="page-header">
        <div>
          <div class="eyebrow">Project Registry</div>
          <h1 class="mt-1 text-3xl font-bold tracking-tight text-text">Projects</h1>
          <p class="mt-2 text-sm text-text-muted">Manage projects, platforms, and DSN keys</p>
        </div>
        <button v-if="auth.isAdmin" @click="showCreate = true" class="btn-primary">
          <Icon name="ph:plus" /> New Project
        </button>
      </div>

      <!-- Create Modal -->
      <div v-if="showCreate" class="fixed inset-0 bg-black/50 flex items-center justify-center z-50" @click.self="showCreate = false">
        <div class="card w-full max-w-md">
          <h2 class="text-lg font-semibold text-text mb-4">Create Project</h2>
          <form @submit.prevent="createProject" class="space-y-4">
            <div>
              <label class="block text-xs font-medium text-text-muted mb-1.5">Project Name</label>
              <input v-model="newProject.name" class="input" placeholder="My App" required autofocus />
            </div>
            <div>
              <label class="block text-xs font-medium text-text-muted mb-1.5">Platform</label>
              <select v-model="newProject.platform" class="input">
                <option value="javascript">JavaScript / Vue / Nuxt</option>
                <option value="node">Node.js / Bun</option>
                <option value="python">Python</option>
                <option value="java">Spring Boot / Java</option>
              </select>
            </div>
            <div v-if="error" class="text-xs text-error bg-error/10 rounded-lg px-3 py-2">{{ error }}</div>
            <div class="flex gap-2 justify-end">
              <button type="button" @click="showCreate = false" class="btn-secondary">Cancel</button>
              <button type="submit" class="btn-primary">Create</button>
            </div>
          </form>
        </div>
      </div>

      <!-- Projects Grid -->
      <div v-if="projects.length === 0" class="card text-center py-12">
        <p class="text-text-dim text-sm">No projects yet. Create your first project to start tracking errors.</p>
      </div>
      <div v-else class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <div v-for="p in projects" :key="p.id" class="card group cursor-pointer hover:border-primary/40 transition-all"
             @click="navigateTo(`/projects/${p.id}`)">
          <div class="flex items-start justify-between mb-3">
            <div>
              <h3 class="text-sm font-semibold text-text">{{ p.name }}</h3>
              <p class="text-[10px] text-text-dim mt-0.5">{{ p.slug }}</p>
            </div>
            <span class="badge text-[10px]" :class="platformBadge(p.platform)">{{ p.platform }}</span>
          </div>
          <div class="rounded-md border border-surface-hover bg-bg-dark p-3 font-mono text-[10px] text-text-dim break-all">
            DSN: https://{{ p.dsnPublic }}@host/api/ingest/{{ p.dsnPublic }}
          </div>
          <div class="flex items-center justify-between mt-3 pt-3 border-t border-surface-hover">
            <span class="text-[10px] text-text-dim">Created {{ formatDate(p.createdAt) }}</span>
            <div class="flex items-center gap-2">
              <NuxtLink :to="`/projects/${p.id}/settings`" @click.stop class="text-[10px] text-text-muted hover:text-text transition-colors">
                Settings
              </NuxtLink>
              <button @click.stop="regenerateDsn(p.id)" class="text-[10px] text-primary-light hover:text-primary transition-colors">
                Regenerate DSN
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </NuxtLayout>
</template>

<script setup lang="ts">
definePageMeta({ middleware: 'auth' });
const config = useRuntimeConfig();
const auth = useAuthStore();

interface Project { id: string; name: string; slug: string; platform: string; dsnPublic: string; dsnSecret: string; createdAt: string; }

const projects = ref<Project[]>([]);
const showCreate = ref(false);
const error = ref('');
const newProject = ref({ name: '', platform: 'javascript' });

const platformBadge = (p: string) => ({
  javascript: 'badge-info', node: 'badge-success',
  python: 'badge-warning', java: 'badge-error',
}[p] || 'badge-info');

const formatDate = (d: string) => new Date(d).toLocaleDateString();

const fetchProjects = async () => {
  const res = await fetch(`${config.public.apiUrl}/api/projects?limit=100`, {
    headers: { Authorization: `Bearer ${auth.token}` },
  });
  if (res.ok) {
    const data = await res.json();
    projects.value = data.projects || [];
  }
};

const createProject = async () => {
  error.value = '';
  const res = await fetch(`${config.public.apiUrl}/api/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
    body: JSON.stringify(newProject.value),
  });
  if (res.ok) {
    showCreate.value = false;
    newProject.value = { name: '', platform: 'javascript' };
    fetchProjects();
  } else {
    error.value = (await res.json()).error || 'Failed to create project';
  }
};

const regenerateDsn = async (id: string) => {
  const res = await fetch(`${config.public.apiUrl}/api/projects/${id}/regenerate-dsn`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${auth.token}` },
  });
  if (res.ok) fetchProjects();
};

onMounted(fetchProjects);
</script>
