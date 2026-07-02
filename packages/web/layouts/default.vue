<template>
  <div class="min-h-screen bg-bg-dark text-text md:flex">
    <aside class="hidden w-64 shrink-0 border-r border-surface-hover bg-bg md:flex md:flex-col">
      <div class="border-b border-surface-hover px-4 py-4">
        <NuxtLink to="/dashboard" class="flex items-center gap-3">
          <div class="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-sm font-black text-white shadow-lg shadow-primary/20">
            H
          </div>
          <div class="min-w-0">
            <div class="text-sm font-bold tracking-tight text-text">huyentry.io</div>
            <div class="text-[11px] font-medium text-text-dim">Error intelligence</div>
          </div>
        </NuxtLink>
        <div class="mt-4 flex items-center justify-between rounded-lg border border-surface-hover bg-bg-dark px-3 py-2">
          <span class="flex items-center gap-2 text-xs font-semibold text-text-muted">
            <span class="h-2 w-2 rounded-full bg-success shadow-[0_0_16px_rgba(47,191,113,0.65)]" />
            Self-hosted
          </span>
          <span class="badge badge-info text-[10px]">Ops</span>
        </div>
      </div>

      <nav class="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        <section class="space-y-1">
          <div class="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-text-dim">Monitor</div>
          <NuxtLink to="/dashboard" class="sidebar-link" :class="{ active: $route.path === '/dashboard' }">
            <Icon name="ph:squares-four" />
            <span>Dashboard</span>
          </NuxtLink>
          <NuxtLink to="/issues" class="sidebar-link" :class="{ active: $route.path.startsWith('/issues') }">
            <Icon name="ph:bug" />
            <span>Issues</span>
          </NuxtLink>
          <NuxtLink v-if="auth.isAdmin" to="/alerts" class="sidebar-link" :class="{ active: $route.path.startsWith('/alerts') }">
            <Icon name="ph:bell" />
            <span>Alerts</span>
          </NuxtLink>
        </section>

        <section class="space-y-1">
          <div class="flex items-center justify-between px-3 pb-1">
            <span class="text-[11px] font-bold uppercase tracking-wider text-text-dim">Projects</span>
            <NuxtLink v-if="auth.isAdmin" to="/projects" class="text-text-dim transition-colors hover:text-text" title="Manage projects">
              <Icon name="ph:plus-circle" />
            </NuxtLink>
          </div>
          <NuxtLink
            v-for="project in projects"
            :key="project.id"
            :to="`/projects/${project.id}`"
            class="sidebar-link text-xs"
            :class="{ active: $route.params.id === project.id }"
          >
            <Icon name="ph:folder" class="text-sm" />
            <span class="truncate">{{ project.name }}</span>
          </NuxtLink>
          <NuxtLink v-if="auth.isAdmin" to="/projects" class="sidebar-link text-xs">
            <Icon name="ph:plus" class="text-sm" />
            <span>Manage Projects</span>
          </NuxtLink>
        </section>

        <section class="space-y-1">
          <div class="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-text-dim">System</div>
          <NuxtLink to="/settings" class="sidebar-link" :class="{ active: $route.path.startsWith('/settings') }">
            <Icon name="ph:gear" />
            <span>Settings</span>
          </NuxtLink>
          <NuxtLink v-if="auth.isAdmin" to="/integrations" class="sidebar-link" :class="{ active: $route.path === '/integrations' }">
            <Icon name="ph:plug" />
            <span>Integrations</span>
          </NuxtLink>
          <div class="sidebar-link opacity-60">
            <Icon name="ph:robot" />
            <span>AI Agent</span>
            <span class="ml-auto badge badge-info text-[10px]">Soon</span>
          </div>
        </section>
      </nav>

      <div class="border-t border-surface-hover p-3">
        <div class="flex items-center gap-3 rounded-lg border border-surface-hover bg-bg-dark p-3">
          <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-active text-xs font-bold text-text">
            {{ userInitial }}
          </div>
          <div class="min-w-0 flex-1">
            <div class="truncate text-xs font-semibold text-text">{{ auth.user?.email }}</div>
            <div class="text-[10px] font-medium uppercase tracking-wider text-text-dim">{{ auth.user?.role }}</div>
          </div>
          <button @click="auth.logout()" class="btn-icon text-text-dim hover:text-text" title="Logout">
            <Icon name="ph:sign-out" class="text-lg" />
          </button>
        </div>
      </div>
    </aside>

    <main class="min-w-0 flex-1">
      <div class="flex items-center justify-between border-b border-surface-hover bg-bg px-4 py-3 md:hidden">
        <NuxtLink to="/dashboard" class="flex items-center gap-2">
          <div class="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-xs font-black text-white">H</div>
          <span class="text-sm font-bold">huyentry.io</span>
        </NuxtLink>
        <button @click="auth.logout()" class="btn-icon text-text-dim" title="Logout">
          <Icon name="ph:sign-out" />
        </button>
      </div>
      <slot />
    </main>
  </div>
</template>

<script setup lang="ts">
const auth = useAuthStore();
const config = useRuntimeConfig();

interface Project { id: string; name: string; slug: string; }
const projects = ref<Project[]>([]);
const userInitial = computed(() => auth.user?.email?.[0]?.toUpperCase() || 'H');

onMounted(async () => {
  if (!auth.isAuthenticated) {
    navigateTo('/login');
    return;
  }
  try {
    const res = await fetch(`${config.public.apiUrl}/api/projects?limit=20`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    if (res.ok) {
      const data = await res.json();
      projects.value = data.projects || [];
    }
  } catch {}
});
</script>
