<template>
  <NuxtLayout>
    <div class="page-shell">
      <div class="page-header">
        <div>
          <div class="eyebrow">Operations</div>
          <h1 class="text-2xl font-bold text-text">Alerts</h1>
          <p class="mt-1 text-sm text-text-muted">Rules, channels, filters, and delivery status.</p>
        </div>
        <button v-if="auth.isAdmin" @click="openCreate" class="btn-primary">
          <Icon name="ph:plus" />
          Alert Rule
        </button>
      </div>

      <div class="toolbar">
        <select v-model="selectedProjectId" class="input max-w-xs text-xs">
          <option value="">All projects</option>
          <option v-for="project in projects" :key="project.id" :value="project.id">{{ project.name }}</option>
        </select>
        <button @click="refreshAll" class="btn-secondary btn-sm" :disabled="loading">
          <Icon name="ph:arrows-clockwise" />
          Refresh
        </button>
      </div>

      <section class="space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold text-text">Alert Rules</h2>
          <span class="text-xs text-text-dim">{{ visibleRules.length }} rules</span>
        </div>

        <div v-if="visibleRules.length === 0" class="card py-10 text-center">
          <p class="text-sm text-text-dim">No alert rules yet.</p>
        </div>

        <div v-else class="space-y-3">
          <article v-for="rule in visibleRules" :key="rule.id" class="card">
            <div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div class="min-w-0 space-y-3">
                <div class="flex flex-wrap items-center gap-2">
                  <h3 class="max-w-xl truncate text-sm font-semibold text-text">{{ rule.name }}</h3>
                  <span class="badge" :class="severityClass(rule.severity)">{{ rule.severity }}</span>
                  <span class="badge" :class="rule.enabled ? 'badge-success' : 'badge-warning'">
                    {{ rule.enabled ? 'Active' : 'Paused' }}
                  </span>
                  <span class="text-xs text-text-dim">{{ projectName(rule.projectId) }}</span>
                </div>

                <div class="flex flex-wrap items-center gap-2 text-xs text-text-muted">
                  <span class="badge badge-info">new_issue</span>
                  <span v-for="filter in filterSummary(rule.filters)" :key="filter" class="badge bg-bg-dark text-text-muted ring-1 ring-surface-hover">
                    {{ filter }}
                  </span>
                </div>

                <div class="flex flex-wrap items-center gap-2 text-xs text-text-muted">
                  <span v-for="channel in rule.channels" :key="channel.id" class="inline-flex items-center gap-1 rounded-md bg-bg-dark px-2 py-1 ring-1 ring-surface-hover">
                    <Icon :name="channel.type === 'telegram_chat' ? 'ph:telegram-logo' : 'ph:webhooks-logo'" class="text-primary-light" />
                    {{ channelLabel(channel) }}
                  </span>
                </div>
              </div>

              <div v-if="auth.isAdmin" class="flex shrink-0 flex-wrap items-center gap-2">
                <button @click="testRule(rule.id)" class="btn-secondary btn-sm" :disabled="testingId === rule.id" title="Send test alert">
                  <Icon name="ph:paper-plane-tilt" />
                  Test
                </button>
                <button @click="openEdit(rule)" class="btn-icon" title="Edit">
                  <Icon name="ph:pencil-simple" />
                </button>
                <button @click="toggleRule(rule.id)" class="btn-icon" :title="rule.enabled ? 'Pause' : 'Activate'">
                  <Icon :name="rule.enabled ? 'ph:pause' : 'ph:play'" />
                </button>
                <button @click="deleteRule(rule.id)" class="btn-icon text-error hover:text-error" title="Delete">
                  <Icon name="ph:trash" />
                </button>
              </div>
            </div>
          </article>
        </div>
      </section>

      <section class="space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold text-text">Delivery History</h2>
          <button @click="fetchDeliveries" class="btn-ghost btn-sm" :disabled="deliveryLoading">
            <Icon name="ph:arrows-clockwise" />
            Reload
          </button>
        </div>

        <div class="overflow-x-auto rounded-lg border border-surface-hover bg-surface">
          <table class="data-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Rule</th>
                <th>Channel</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Response</th>
                <th>Error</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="visibleDeliveries.length === 0">
                <td colspan="7" class="text-center text-text-dim">No deliveries recorded.</td>
              </tr>
              <tr v-for="delivery in visibleDeliveries" :key="delivery.id">
                <td class="whitespace-nowrap text-xs text-text-muted">{{ formatDate(delivery.createdAt) }}</td>
                <td class="max-w-[220px] truncate text-text">{{ delivery.ruleName || 'Deleted rule' }}</td>
                <td class="text-text-muted">{{ delivery.channelType }}</td>
                <td><span class="badge" :class="deliveryStatusClass(delivery.status)">{{ delivery.status }}</span></td>
                <td class="text-text-muted">{{ delivery.attempts }}</td>
                <td class="text-text-muted">{{ delivery.responseStatus || '-' }}</td>
                <td class="max-w-[360px] truncate text-text-dim" :title="delivery.error || ''">{{ delivery.error || '-' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <div v-if="showEditor" class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" @click.self="closeEditor">
        <div class="card w-full max-w-3xl max-h-[88vh] overflow-y-auto">
          <div class="mb-5 flex items-center justify-between gap-3">
            <div>
              <h2 class="text-lg font-semibold text-text">{{ editingRuleId ? 'Edit Alert Rule' : 'Create Alert Rule' }}</h2>
              <p class="text-xs text-text-muted">Trigger: new issue</p>
            </div>
            <button @click="closeEditor" class="btn-icon" type="button" title="Close">
              <Icon name="ph:x" />
            </button>
          </div>

          <form @submit.prevent="saveRule" class="space-y-5">
            <div class="grid gap-3 md:grid-cols-2">
              <div>
                <label class="mb-1.5 block text-xs font-medium text-text-muted">Project</label>
                <select v-model="form.projectId" class="input" :disabled="Boolean(editingRuleId)" required>
                  <option value="">Select project...</option>
                  <option v-for="project in projects" :key="project.id" :value="project.id">{{ project.name }}</option>
                </select>
              </div>
              <div>
                <label class="mb-1.5 block text-xs font-medium text-text-muted">Rule Name</label>
                <input v-model="form.name" class="input" placeholder="Production errors" required />
              </div>
              <div>
                <label class="mb-1.5 block text-xs font-medium text-text-muted">Severity</label>
                <select v-model="form.severity" class="input">
                  <option value="info">Info</option>
                  <option value="warning">Warning</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <label class="flex items-center gap-3 rounded-md border border-surface-hover bg-bg-dark px-3 py-2 text-sm text-text">
                <input v-model="form.enabled" type="checkbox" class="rounded border-surface-hover bg-surface" />
                Enabled
              </label>
            </div>

            <div class="grid gap-3 md:grid-cols-4">
              <div>
                <label class="mb-1.5 block text-xs font-medium text-text-muted">Environment</label>
                <input v-model="form.filters.environment" class="input" placeholder="production" />
              </div>
              <div>
                <label class="mb-1.5 block text-xs font-medium text-text-muted">Release</label>
                <input v-model="form.filters.release" class="input" placeholder="1.4.0" />
              </div>
              <div>
                <label class="mb-1.5 block text-xs font-medium text-text-muted">Level</label>
                <select v-model="form.filters.level" class="input">
                  <option value="">Any</option>
                  <option value="debug">Debug</option>
                  <option value="info">Info</option>
                  <option value="warning">Warning</option>
                  <option value="error">Error</option>
                  <option value="fatal">Fatal</option>
                </select>
              </div>
              <div>
                <label class="mb-1.5 block text-xs font-medium text-text-muted">Min Events</label>
                <input v-model.number="form.filters.minEvents" class="input" min="1" type="number" placeholder="1" />
              </div>
            </div>

            <div class="space-y-3">
              <div class="flex items-center justify-between">
                <label class="text-xs font-medium text-text-muted">Channels</label>
                <button type="button" @click="addChannel" class="btn-secondary btn-sm">
                  <Icon name="ph:plus" />
                  Channel
                </button>
              </div>

              <div v-for="(channel, index) in form.channels" :key="index" class="rounded-lg border border-surface-hover bg-bg-dark p-3">
                <div class="grid gap-3 md:grid-cols-[180px_1fr_120px_40px]">
                  <select v-model="channel.type" @change="resetChannelConfig(channel)" class="input text-xs">
                    <option value="telegram_chat">Telegram Chat</option>
                    <option value="webhook">Webhook</option>
                  </select>

                  <div v-if="channel.type === 'telegram_chat'" class="grid gap-2 sm:grid-cols-2">
                    <input v-model="channel.config.chat_id" class="input text-xs" placeholder="Chat ID" required />
                    <input v-model="channel.config.topic_id" class="input text-xs" placeholder="Topic ID" />
                  </div>

                  <div v-else class="grid gap-2 sm:grid-cols-2">
                    <input v-model="channel.config.url" class="input text-xs" placeholder="https://example.com/alerts" required />
                    <input v-model="channel.config.secret" class="input text-xs" placeholder="Secret" />
                  </div>

                  <input v-model.number="channel.throttleSeconds" class="input text-xs" min="0" type="number" placeholder="60" />

                  <button type="button" @click="removeChannel(index)" class="btn-icon text-error hover:text-error" title="Remove channel">
                    <Icon name="ph:x" />
                  </button>
                </div>
              </div>
            </div>

            <div v-if="error" class="rounded-md bg-error/10 px-3 py-2 text-xs text-error">{{ error }}</div>

            <div class="flex justify-end gap-2 border-t border-surface-hover pt-4">
              <button type="button" @click="closeEditor" class="btn-secondary">Cancel</button>
              <button type="submit" class="btn-primary" :disabled="saving">
                <Icon name="ph:floppy-disk" />
                {{ saving ? 'Saving...' : 'Save Rule' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  </NuxtLayout>
</template>

<script setup lang="ts">
definePageMeta({ middleware: 'auth' });

const config = useRuntimeConfig();
const auth = useAuthStore();

type Severity = 'info' | 'warning' | 'critical';
type ChannelType = 'telegram_chat' | 'webhook';

interface Project {
  id: string;
  name: string;
}

interface AlertChannel {
  id?: string;
  type: ChannelType;
  config: Record<string, string>;
  throttleSeconds: number;
}

interface AlertFilters {
  environment?: string;
  release?: string;
  level?: string;
  minEvents?: number | null;
}

interface AlertRuleForm {
  projectId: string;
  name: string;
  severity: Severity;
  enabled: boolean;
  filters: AlertFilters;
  channels: AlertChannel[];
}

const projects = ref<Project[]>([]);
const rules = ref<any[]>([]);
const deliveries = ref<any[]>([]);
const selectedProjectId = ref('');
const showEditor = ref(false);
const editingRuleId = ref<string | null>(null);
const loading = ref(false);
const deliveryLoading = ref(false);
const saving = ref(false);
const testingId = ref<string | null>(null);
const error = ref('');

const defaultChannel = (): AlertChannel => ({
  type: 'telegram_chat',
  config: { chat_id: '', topic_id: '' },
  throttleSeconds: 60,
});

const defaultForm = (): AlertRuleForm => ({
  projectId: selectedProjectId.value || '',
  name: '',
  severity: 'warning',
  enabled: true,
  filters: {
    environment: '',
    release: '',
    level: '',
    minEvents: null,
  },
  channels: [defaultChannel()],
});

const form = ref<AlertRuleForm>(defaultForm());

const projectMap = computed(() => new Map(projects.value.map((project) => [project.id, project.name])));

const visibleRules = computed(() => {
  if (!selectedProjectId.value) return rules.value;
  return rules.value.filter((rule) => rule.projectId === selectedProjectId.value);
});

const visibleDeliveries = computed(() => {
  if (!selectedProjectId.value) return deliveries.value;
  return deliveries.value.filter((delivery) => delivery.projectId === selectedProjectId.value);
});

const projectName = (projectId: string) => projectMap.value.get(projectId) || projectId.slice(0, 8);

const severityClass = (severity: string) => {
  if (severity === 'critical') return 'badge-critical';
  if (severity === 'warning') return 'badge-warning';
  return 'badge-info';
};

const deliveryStatusClass = (status: string) => {
  if (status === 'sent') return 'badge-success';
  if (status === 'throttled') return 'badge-warning';
  return 'badge-error';
};

const parseJsonMaybe = (value: unknown) => {
  if (!value) return {};
  if (typeof value !== 'string') return value as Record<string, unknown>;
  try {
    return JSON.parse(value) as Record<string, unknown>;
  } catch {
    return {};
  }
};

const filterSummary = (rawFilters: unknown) => {
  const filters = parseJsonMaybe(rawFilters);
  const items = [];
  if (filters.environment) items.push(`env:${filters.environment}`);
  if (filters.release) items.push(`release:${filters.release}`);
  if (filters.level) items.push(`level:${filters.level}`);
  if (filters.minEvents) items.push(`min:${filters.minEvents}`);
  return items.length ? items : ['all events'];
};

const channelLabel = (channel: AlertChannel) => {
  if (channel.type === 'telegram_chat') {
    const chatId = channel.config?.chat_id || 'chat';
    return channel.config?.topic_id ? `Telegram ${chatId}/${channel.config.topic_id}` : `Telegram ${chatId}`;
  }
  return 'Webhook';
};

const formatDate = (value: string) => new Date(value).toLocaleString();

const normalizeChannel = (channel: any): AlertChannel => {
  const config = parseJsonMaybe(channel.config) as Record<string, string>;
  if (channel.type === 'webhook') {
    return {
      id: channel.id,
      type: 'webhook',
      config: {
        url: config.url || '',
        secret: config.secret || '',
      },
      throttleSeconds: channel.throttleSeconds ?? 60,
    };
  }

  return {
    id: channel.id,
    type: 'telegram_chat',
    config: {
      chat_id: config.chat_id || '',
      topic_id: config.topic_id || '',
    },
    throttleSeconds: channel.throttleSeconds ?? 60,
  };
};

const normalizeFilters = (rawFilters: unknown): AlertFilters => {
  const filters = parseJsonMaybe(rawFilters);
  return {
    environment: String(filters.environment || ''),
    release: String(filters.release || ''),
    level: String(filters.level || ''),
    minEvents: filters.minEvents ? Number(filters.minEvents) : null,
  };
};

const buildPayload = () => {
  const filters: AlertFilters = {};
  if (form.value.filters.environment?.trim()) filters.environment = form.value.filters.environment.trim();
  if (form.value.filters.release?.trim()) filters.release = form.value.filters.release.trim();
  if (form.value.filters.level) filters.level = form.value.filters.level;
  if (Number(form.value.filters.minEvents || 0) > 1) filters.minEvents = Number(form.value.filters.minEvents);

  return {
    projectId: form.value.projectId,
    name: form.value.name.trim(),
    severity: form.value.severity,
    enabled: form.value.enabled,
    filters,
    channels: form.value.channels.map((channel) => ({
      type: channel.type,
      config: channel.type === 'telegram_chat'
        ? {
            chat_id: channel.config.chat_id?.trim(),
            topic_id: channel.config.topic_id?.trim() || undefined,
          }
        : {
            url: channel.config.url?.trim(),
            secret: channel.config.secret?.trim() || undefined,
          },
      throttleSeconds: Number(channel.throttleSeconds || 0),
    })),
  };
};

const openCreate = () => {
  editingRuleId.value = null;
  form.value = defaultForm();
  error.value = '';
  showEditor.value = true;
};

const openEdit = (rule: any) => {
  editingRuleId.value = rule.id;
  form.value = {
    projectId: rule.projectId,
    name: rule.name,
    severity: rule.severity,
    enabled: Boolean(rule.enabled),
    filters: normalizeFilters(rule.filters),
    channels: rule.channels?.length ? rule.channels.map(normalizeChannel) : [defaultChannel()],
  };
  error.value = '';
  showEditor.value = true;
};

const closeEditor = () => {
  showEditor.value = false;
  editingRuleId.value = null;
  error.value = '';
};

const resetChannelConfig = (channel: AlertChannel) => {
  channel.config = channel.type === 'webhook'
    ? { url: '', secret: '' }
    : { chat_id: '', topic_id: '' };
};

const addChannel = () => {
  form.value.channels.push(defaultChannel());
};

const removeChannel = (index: number) => {
  if (form.value.channels.length === 1) return;
  form.value.channels.splice(index, 1);
};

const fetchRules = async () => {
  loading.value = true;
  try {
    const res = await fetch(`${config.public.apiUrl}/api/alerts`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    if (res.ok) {
      const data = await res.json();
      rules.value = data.rules || [];
    }
  } finally {
    loading.value = false;
  }
};

const fetchDeliveries = async () => {
  deliveryLoading.value = true;
  try {
    const res = await fetch(`${config.public.apiUrl}/api/alerts/deliveries?limit=50`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    if (res.ok) {
      const data = await res.json();
      deliveries.value = data.deliveries || [];
    }
  } finally {
    deliveryLoading.value = false;
  }
};

const fetchProjects = async () => {
  const res = await fetch(`${config.public.apiUrl}/api/projects?limit=100`, {
    headers: { Authorization: `Bearer ${auth.token}` },
  });
  if (res.ok) {
    const data = await res.json();
    projects.value = data.projects || [];
  }
};

const refreshAll = async () => {
  await Promise.all([fetchRules(), fetchDeliveries()]);
};

const saveRule = async () => {
  error.value = '';
  saving.value = true;

  try {
    const url = editingRuleId.value
      ? `${config.public.apiUrl}/api/alerts/${editingRuleId.value}`
      : `${config.public.apiUrl}/api/alerts`;
    const method = editingRuleId.value ? 'PUT' : 'POST';
    const payload = buildPayload();

    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      error.value = (await res.json()).error || 'Failed to save alert';
      return;
    }

    closeEditor();
    await fetchRules();
  } finally {
    saving.value = false;
  }
};

const testRule = async (id: string) => {
  testingId.value = id;
  try {
    await fetch(`${config.public.apiUrl}/api/alerts/${id}/test`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    await new Promise((resolve) => setTimeout(resolve, 600));
    await fetchDeliveries();
  } finally {
    testingId.value = null;
  }
};

const toggleRule = async (id: string) => {
  await fetch(`${config.public.apiUrl}/api/alerts/${id}/toggle`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${auth.token}` },
  });
  await fetchRules();
};

const deleteRule = async (id: string) => {
  if (!confirm('Delete this alert rule?')) return;

  await fetch(`${config.public.apiUrl}/api/alerts/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${auth.token}` },
  });
  await refreshAll();
};

onMounted(async () => {
  await fetchProjects();
  await refreshAll();
});
</script>
