<template>
  <NuxtLayout>
    <div class="page-shell">
      <!-- Back -->
      <NuxtLink to="/issues" class="text-sm text-text-muted hover:text-text transition-colors inline-flex items-center gap-1">
        <Icon name="ph:arrow-left" /> Back to Issues
      </NuxtLink>

      <!-- Header -->
      <div class="page-header">
        <div class="flex w-full items-start justify-between gap-4">
          <div class="flex-1 min-w-0">
            <div class="eyebrow">Issue Detail</div>
            <h1 class="mt-1 text-2xl font-bold tracking-tight text-text break-words">{{ issue?.title }}</h1>
            <div class="flex items-center gap-3 mt-2 text-xs text-text-muted">
              <span>{{ issue?.culprit }}</span>
              <span>•</span>
              <span class="font-mono">{{ issue?.fingerprint?.slice(0, 12) }}</span>
              <span>•</span>
              <span>{{ issue?.eventCount }} events</span>
            </div>
          </div>
          <div class="flex items-center gap-2 flex-shrink-0">
            <button @click="updateStatus('ignored')" class="btn-secondary btn-sm">Ignore</button>
            <button @click="updateStatus('resolved')" class="btn-primary btn-sm">Resolve</button>
          </div>
        </div>
      </div>

      <!-- Stats Row -->
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div class="stat-card py-3 px-4">
          <div class="text-[10px] text-text-dim uppercase tracking-wider">Status</div>
          <div class="mt-1">
            <span class="badge text-xs" :class="statusBadge(issue?.status)">{{ issue?.status }}</span>
          </div>
        </div>
        <div class="stat-card py-3 px-4">
          <div class="text-[10px] text-text-dim uppercase tracking-wider">Events</div>
          <div class="mt-1 text-lg font-bold text-text">{{ issue?.eventCount }}</div>
        </div>
        <div class="stat-card py-3 px-4">
          <div class="text-[10px] text-text-dim uppercase tracking-wider">Users Affected</div>
          <div class="mt-1 text-lg font-bold text-text">{{ issue?.userCount }}</div>
        </div>
        <div class="stat-card py-3 px-4">
          <div class="text-[10px] text-text-dim uppercase tracking-wider">Last Seen</div>
          <div class="mt-1 text-sm font-medium text-text">{{ formatDate(issue?.lastSeen) }}</div>
        </div>
      </div>

      <!-- Tab Bar -->
      <div class="flex items-center gap-1 border-b border-surface-hover">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          @click="activeTab = tab.id"
          class="px-4 py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px"
          :class="activeTab === tab.id
            ? 'text-primary-light border-primary'
            : 'text-text-muted border-transparent hover:text-text'"
        >
          {{ tab.label }}
        </button>
      </div>

      <!-- Tab: Details -->
      <div v-if="activeTab === 'details'" class="space-y-6">
        <!-- Stack Trace -->
        <div class="card">
          <h3 class="text-sm font-semibold text-text mb-3">Stack Trace</h3>
          <div v-if="selectedEvent" class="bg-bg-dark rounded-md border border-surface-hover p-4 overflow-x-auto">
            <div v-for="(frame, i) in frames" :key="i" class="flex gap-3 py-1.5 text-xs group hover:bg-surface-hover/50 -mx-2 px-2 rounded">
              <span class="text-text-dim font-mono w-6 text-right flex-shrink-0">{{ i }}</span>
              <span class="text-primary-light font-mono flex-shrink-0">{{ frame.function || 'anonymous' }}</span>
              <span class="text-text-muted truncate">{{ frame.filename }}:{{ frame.lineno }}</span>
            </div>
            <div v-if="!frames.length" class="text-text-dim text-xs">No stack trace available</div>
          </div>
          <div v-else class="text-text-dim text-sm">Select an event to view stack trace</div>
        </div>

        <!-- Breadcrumbs -->
        <div class="card">
          <h3 class="text-sm font-semibold text-text mb-3">Breadcrumbs</h3>
          <div v-if="breadcrumbs.length > 0" class="space-y-1">
            <div v-for="(bc, i) in breadcrumbs" :key="i" class="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-surface-hover/50 text-xs">
              <span class="text-text-dim font-mono w-16 flex-shrink-0">{{ formatTime(bc.timestamp) }}</span>
              <span class="w-16 flex-shrink-0">
                <span class="badge text-[10px]" :class="bc.level === 'error' ? 'badge-error' : bc.level === 'warning' ? 'badge-warning' : 'badge-info'">
                  {{ bc.level || 'info' }}
                </span>
              </span>
              <span class="text-text">{{ bc.message }}</span>
              <span class="text-text-dim ml-auto">{{ bc.category }}</span>
            </div>
          </div>
          <div v-else class="text-text-dim text-xs">No breadcrumbs</div>
        </div>

        <!-- Tags & Context -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="card">
            <h3 class="text-sm font-semibold text-text mb-3">Tags</h3>
            <div v-if="tags && Object.keys(tags).length" class="flex flex-wrap gap-2">
              <span v-for="(v, k) in tags" :key="k" class="badge badge-info text-[10px]">{{ k }}: {{ v }}</span>
            </div>
            <div v-else class="text-text-dim text-xs">No tags</div>
          </div>
          <div class="card">
            <h3 class="text-sm font-semibold text-text mb-3">Context</h3>
            <div v-if="context" class="space-y-2 text-xs">
              <div v-if="context.os" class="flex justify-between"><span class="text-text-dim">OS</span><span class="text-text">{{ context.os.name }}</span></div>
              <div v-if="context.browser" class="flex justify-between"><span class="text-text-dim">Browser</span><span class="text-text">{{ context.browser.name }}</span></div>
              <div v-if="context.runtime" class="flex justify-between"><span class="text-text-dim">Runtime</span><span class="text-text">{{ context.runtime.name }}</span></div>
            </div>
            <div v-else class="text-text-dim text-xs">No context</div>
          </div>
        </div>

        <!-- Events List -->
        <div class="card">
          <h3 class="text-sm font-semibold text-text mb-3">Recent Events ({{ events.length }})</h3>
          <div v-if="events.length > 0" class="space-y-1">
            <div
              v-for="event in events"
              :key="event.id"
              @click="selectEvent(event.id)"
              class="flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer transition-colors text-xs"
              :class="selectedEventId === event.id ? 'bg-primary/15' : 'hover:bg-surface-hover/50'"
            >
              <span class="text-text-dim font-mono w-20">{{ event.event_id?.slice(0, 8) }}</span>
              <span class="text-text-dim">{{ formatDate(event.timestamp) }}</span>
              <span class="text-text">{{ event.environment }}</span>
              <span class="text-text-dim ml-auto truncate">{{ event.os }} / {{ event.browser }}</span>
            </div>
          </div>
          <div v-else class="text-text-dim text-xs">No events recorded</div>
        </div>
      </div>

      <!-- Tab: AI Analysis (placeholder) -->
      <div v-if="activeTab === 'ai'" class="card">
        <div class="text-center py-12 space-y-4">
          <div class="w-16 h-16 bg-primary/20 rounded-2xl flex items-center justify-center mx-auto">
            <Icon name="ph:robot" class="text-3xl text-primary" />
          </div>
          <div>
            <h3 class="text-lg font-semibold text-text">AI Analysis</h3>
            <p class="text-sm text-text-muted mt-1 max-w-md mx-auto">
              AI-powered error analysis is coming soon. Get automatic severity scoring, root cause detection, and fix suggestions.
            </p>
          </div>
          <div class="flex items-center justify-center gap-2">
            <span class="badge badge-info">Coming Soon</span>
          </div>
          <!-- Placeholder chat UI -->
          <div class="max-w-lg mx-auto mt-6 bg-bg-dark rounded-lg p-4 border border-surface-hover text-left space-y-3">
            <div class="flex items-start gap-3">
              <div class="w-6 h-6 bg-primary rounded-lg flex items-center justify-center flex-shrink-0">
                <Icon name="ph:robot" class="text-white text-xs" />
              </div>
              <div class="bg-surface rounded-lg rounded-tl-none px-3 py-2 text-xs text-text max-w-[80%]">
                This is where the AI agent will analyze errors and suggest fixes.
              </div>
            </div>
            <div class="flex items-start gap-3">
              <div class="w-6 h-6 bg-surface-hover rounded-lg flex items-center justify-center flex-shrink-0">
                <Icon name="ph:user" class="text-text-muted text-xs" />
              </div>
              <div class="bg-surface rounded-lg rounded-tl-none px-3 py-2 text-xs text-text max-w-[80%]">
                You'll be able to chat with the AI about this specific error.
              </div>
            </div>
          </div>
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

const issue = ref<any>(null);
const events = ref<any[]>([]);
const fullEvents = ref<any[]>([]);
const activeTab = ref('details');
const selectedEventId = ref<string | null>(null);

const tabs = [
  { id: 'details', label: 'Details' },
  { id: 'ai', label: 'AI Analysis' },
];

const statusBadge = (s: string) => ({
  unresolved: 'badge-error', resolved: 'badge-success',
  ignored: 'badge-info', escalating: 'badge-warning',
}[s] || 'badge-info');

const selectedEvent = computed(() => fullEvents.value.find((e: any) => e.event_id === selectedEventId.value));

const frames = computed(() => {
  if (!selectedEvent.value) return [];
  try {
    const trace = typeof selectedEvent.value.stack_trace === 'string'
      ? JSON.parse(selectedEvent.value.stack_trace)
      : selectedEvent.value.stack_trace;
    return trace || [];
  } catch { return []; }
});

const breadcrumbs = computed(() => {
  if (!selectedEvent.value) return [];
  try {
    return typeof selectedEvent.value.breadcrumbs === 'string'
      ? JSON.parse(selectedEvent.value.breadcrumbs)
      : selectedEvent.value.breadcrumbs || [];
  } catch { return []; }
});

const tags = computed(() => {
  if (!selectedEvent.value) return {};
  return selectedEvent.value.tags || {};
});

const context = computed(() => {
  if (!selectedEvent.value) return null;
  try {
    return typeof selectedEvent.value.contexts === 'string'
      ? JSON.parse(selectedEvent.value.contexts)
      : selectedEvent.value.contexts;
  } catch { return null; }
});

const selectEvent = (eventId: string) => {
  selectedEventId.value = eventId;
};

const updateStatus = async (status: string) => {
  await fetch(`${config.public.apiUrl}/api/issues/${route.params.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
    body: JSON.stringify({ status }),
  });
  fetchIssue();
};

const formatDate = (d: string) => d ? new Date(d).toLocaleString() : '—';
const formatTime = (ts: string) => {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
};

const fetchIssue = async () => {
  try {
    const res = await fetch(`${config.public.apiUrl}/api/issues/${route.params.id}`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    if (res.ok) {
      const data = await res.json();
      issue.value = data.issue;
      events.value = data.events || [];
      fullEvents.value = data.fullEvents?.data || [];
      if (fullEvents.value.length > 0) {
        selectedEventId.value = fullEvents.value[0].event_id;
      }
    }
  } catch {}
};

onMounted(fetchIssue);
</script>
