<template>
  <div class="flex h-screen bg-bg-dark">
    <!-- Sidebar -->
    <aside class="w-60 flex-shrink-0 bg-bg border-r border-surface-hover flex flex-col">
      <!-- Logo -->
      <div class="px-5 py-4 border-b border-surface-hover">
        <NuxtLink to="/dashboard" class="flex items-center gap-2">
          <div class="w-8 h-8 bg-primary rounded-lg flex items-center justify-center shadow-lg shadow-primary/20">
            <span class="text-white text-sm font-bold">H</span>
          </div>
          <span class="text-sm font-semibold text-text tracking-tight">huyentry.io</span>
        </NuxtLink>
      </div>

      <!-- Nav -->
      <nav class="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
        <NuxtLink to="/dashboard" class="sidebar-link" :class="{ active: $route.path === '/dashboard' }">
          <Icon name="ph:squares-four" />
          <span>Dashboard</span>
        </NuxtLink>
        <NuxtLink to="/issues" class="sidebar-link" :class="{ active: $route.path.startsWith('/issues') }">
          <Icon name="ph:bug" />
          <span>Issues</span>
        </NuxtLink>

        <div class="h-px bg-surface-hover my-3 mx-3" />

        <div class="px-3 py-1 text-xs font-semibold text-text-dim uppercase tracking-wider">Projects</div>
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
        <NuxtLink v-if="auth.isAdmin" to="/projects" class="sidebar-link text-xs text-text-dim">
          <Icon name="ph:plus" class="text-sm" />
          <span>Add Project</span>
        </NuxtLink>

        <div v-if="auth.isAdmin" class="h-px bg-surface-hover my-3 mx-3" />

        <NuxtLink v-if="auth.isAdmin" to="/alerts" class="sidebar-link" :class="{ active: $route.path.startsWith('/alerts') }">
          <Icon name="ph:bell" />
          <span>Alerts</span>
        </NuxtLink>
        <NuxtLink to="/settings" class="sidebar-link" :class="{ active: $route.path.startsWith('/settings') }">
          <Icon name="ph:gear" />
          <span>Settings</span>
        </NuxtLink>
        <NuxtLink v-if="auth.isAdmin" to="/integrations" class="sidebar-link" :class="{ active: $route.path === '/integrations' }">
          <Icon name="ph:plug" />
          <span>Integrations</span>
        </NuxtLink>

        <div class="px-3 py-1 text-xs font-semibold text-text-dim uppercase tracking-wider mt-3">Future</div>
        <div class="sidebar-link opacity-50 cursor-not-allowed">
          <Icon name="ph:robot" />
          <span>AI Agent</span>
          <span class="ml-auto badge badge-info">Soon</span>
        </div>
      </nav>

      <!-- User -->
      <div class="px-4 py-3 border-t border-surface-hover">
        <div class="flex items-center gap-3">
          <div class="w-8 h-8 bg-primary rounded-lg flex items-center justify-center text-xs font-bold text-white">
            {{ auth.user?.email?.[0]?.toUpperCase() }}
          </div>
          <div class="flex-1 min-w-0">
            <div class="text-xs font-medium text-text truncate">{{ auth.user?.email }}</div>
            <div class="text-[10px] text-text-dim">{{ auth.user?.role }}</div>
          </div>
          <button @click="auth.logout()" class="text-text-dim hover:text-text transition-colors" title="Logout">
            <Icon name="ph:sign-out" class="text-lg" />
          </button>
        </div>
      </div>
    </aside>

    <!-- Main -->
    <main class="flex-1 overflow-y-auto">
      <slot />
    </main>
  </div>
</template>

<script setup lang="ts">
const auth = useAuthStore();
const config = useRuntimeConfig();

interface Project { id: string; name: string; slug: string; }
const projects = ref<Project[]>([]);

onMounted(async () => {
  // Token already loaded by auth-init plugin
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
