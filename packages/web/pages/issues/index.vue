<template>
  <NuxtLayout>
    <div class="page-shell">
      <!-- Header + Filters -->
      <div class="page-header">
        <div>
          <div class="eyebrow">Triage Queue</div>
          <h1 class="mt-1 text-3xl font-bold tracking-tight text-text">Issues</h1>
          <p class="mt-2 text-sm text-text-muted">
            {{ total }} issues found
            <span v-if="searchQuery.trim()" class="text-primary">
              for "{{ searchQuery.trim() }}"
            </span>
          </p>
        </div>
        <div class="toolbar">
          <input
            v-model="searchQuery"
            type="text"
            placeholder="Search issues..."
            class="input w-56 text-xs"
            @keyup.enter="fetchIssues"
          />
          <button v-if="searchQuery" @click="searchQuery = ''; fetchIssues()" class="btn-icon" title="Clear search">
            <Icon name="ph:x" />
          </button>
          <select v-model="statusFilter" class="input w-auto text-xs" @change="fetchIssues">
            <option value="">All Statuses</option>
            <option value="unresolved">Unresolved</option>
            <option value="resolved">Resolved</option>
            <option value="ignored">Ignored</option>
            <option value="escalating">Escalating</option>
          </select>
          <select v-model="projectFilter" class="input w-auto text-xs" @change="fetchIssues">
            <option value="">All Projects</option>
            <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
          <button @click="showBulk = !showBulk" class="btn-icon" title="Bulk select">
            <Icon name="ph:selection" />
          </button>
        </div>
      </div>

      <!-- Bulk Actions Bar -->
      <div v-if="showBulk && selected.length > 0" class="card flex items-center gap-3 border-primary/30 bg-primary/10">
        <span class="text-sm font-semibold text-text">{{ selected.length }} selected</span>
        <button @click="bulkUpdate('resolved')" class="btn-sm btn-secondary">
          <Icon name="ph:check-circle" />
          Resolve
        </button>
        <button @click="bulkUpdate('ignored')" class="btn-sm btn-secondary">
          <Icon name="ph:archive" />
          Ignore
        </button>
        <button @click="selected = []" class="btn-sm btn-ghost">
          <Icon name="ph:x" />
          Clear
        </button>
      </div>

      <!-- Issues Table -->
      <div class="card overflow-hidden p-0">
        <div v-if="issues.length === 0" class="py-12 text-center text-text-dim text-sm">
          No issues found
        </div>
        <div v-else class="overflow-x-auto">
        <table class="data-table">
          <thead>
            <tr>
              <th v-if="showBulk" class="p-3 w-8">
                <input type="checkbox" @change="toggleAll" :checked="allSelected" class="rounded bg-surface" />
              </th>
              <th class="p-3 text-xs font-medium text-text-muted uppercase tracking-wider w-24">ID</th>
              <th class="p-3 text-xs font-medium text-text-muted uppercase tracking-wider">Issue</th>
              <th class="p-3 text-xs font-medium text-text-muted uppercase tracking-wider">Status</th>
              <th class="p-3 text-xs font-medium text-text-muted uppercase tracking-wider text-right">Events</th>
              <th class="p-3 text-xs font-medium text-text-muted uppercase tracking-wider text-right">Users</th>
              <th class="p-3 text-xs font-medium text-text-muted uppercase tracking-wider text-right">Last Seen</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="issue in issues"
              :key="issue.id"
              @click="navigateTo(`/issues/${issue.id}`)"
              class="cursor-pointer"
            >
              <td v-if="showBulk" class="p-3" @click.stop>
                <input type="checkbox" v-model="selected" :value="issue.id" class="rounded bg-surface" />
              </td>
              <td class="p-3">
                <span class="text-[10px] font-mono text-text-dim">{{ issue.fingerprint?.slice(0, 8) }}</span>
              </td>
              <td class="p-3">
                <div class="text-sm text-text font-medium truncate max-w-md">{{ issue.title }}</div>
                <div class="text-[10px] text-text-dim mt-0.5">{{ issue.culprit }}</div>
              </td>
              <td class="p-3">
                <span class="badge" :class="statusBadge(issue.status)">{{ issue.status }}</span>
              </td>
              <td class="p-3 text-right">
                <span class="text-sm text-text font-mono">{{ issue.eventCount }}</span>
              </td>
              <td class="p-3 text-right">
                <span class="text-sm text-text-dim">{{ issue.userCount }}</span>
              </td>
              <td class="p-3 text-right">
                <span class="text-xs text-text-dim">{{ timeAgo(issue.lastSeen) }}</span>
              </td>
            </tr>
          </tbody>
        </table>
        </div>
      </div>

      <!-- Pagination -->
      <div v-if="total > 25" class="flex items-center justify-between text-sm text-text-muted">
        <span>Showing {{ offset + 1 }}–{{ Math.min(offset + 25, total) }} of {{ total }}</span>
        <div class="flex gap-1">
          <button @click="prevPage" :disabled="offset === 0" class="btn-ghost btn-sm" :class="{ 'opacity-50': offset === 0 }">Previous</button>
          <button @click="nextPage" :disabled="offset + 25 >= total" class="btn-ghost btn-sm" :class="{ 'opacity-50': offset + 25 >= total }">Next</button>
        </div>
      </div>
    </div>
  </NuxtLayout>
</template>

<script setup lang="ts">
definePageMeta({ middleware: 'auth' });

const config = useRuntimeConfig();
const auth = useAuthStore();

interface Issue {
  id: string; fingerprint: string; title: string; culprit: string | null;
  status: string; eventCount: number; userCount: number; lastSeen: string;
}
interface Project { id: string; name: string; }

const issues = ref<Issue[]>([]);
const projects = ref<Project[]>([]);
const total = ref(0);
const offset = ref(0);
const statusFilter = ref('');
const projectFilter = ref('');
const searchQuery = ref('');
const showBulk = ref(false);
const selected = ref<string[]>([]);

const allSelected = computed(() => issues.value.length > 0 && selected.value.length === issues.value.length);

const statusBadge = (s: string) => ({
  unresolved: 'badge-error', resolved: 'badge-success',
  ignored: 'badge-info', escalating: 'badge-warning',
}[s] || 'badge-info');

const timeAgo = (d: string) => {
  const diff = Date.now() - new Date(d).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
};

const toggleAll = () => {
  if (allSelected.value) { selected.value = []; }
  else { selected.value = issues.value.map(i => i.id); }
};

const bulkUpdate = async (status: string) => {
  await fetch(`${config.public.apiUrl}/api/issues/bulk`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
    body: JSON.stringify({ issueIds: selected.value, status }),
  });
  selected.value = [];
  fetchIssues();
};

const nextPage = () => { offset.value += 25; fetchIssues(); };
const prevPage = () => { offset.value = Math.max(0, offset.value - 25); fetchIssues(); };

const fetchIssues = async () => {
  const params = new URLSearchParams({ limit: '25', offset: String(offset.value) });
  if (statusFilter.value) params.set('status', statusFilter.value);
  if (projectFilter.value) params.set('projectId', projectFilter.value);
  if (searchQuery.value.trim()) params.set('search', searchQuery.value.trim());

  const res = await fetch(`${config.public.apiUrl}/api/issues?${params}`, {
    headers: { Authorization: `Bearer ${auth.token}` },
  });
  if (res.ok) {
    const data = await res.json();
    issues.value = data.issues;
    total.value = data.total;
  }
};

onMounted(async () => {
  await Promise.all([fetchIssues(), loadProjects()]);
});

async function loadProjects() {
  try {
    const res = await fetch(`${config.public.apiUrl}/api/projects?limit=100`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    if (res.ok) {
      const data = await res.json();
      projects.value = data.projects || [];
    }
  } catch {}
}
</script>
