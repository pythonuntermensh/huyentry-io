<template>
  <NuxtLayout>
    <div class="p-6 space-y-6">
      <div class="flex items-center justify-between">
        <div>
          <h1 class="text-2xl font-bold text-text">Alerts</h1>
          <p class="text-sm text-text-muted mt-1">Configure alert rules and notification channels</p>
        </div>
        <button @click="showCreate = true" class="btn-primary">
          <Icon name="ph:plus" /> New Alert Rule
        </button>
      </div>

      <!-- Create Modal -->
      <div v-if="showCreate" class="fixed inset-0 bg-black/50 flex items-center justify-center z-50" @click.self="showCreate = false">
        <div class="card-3d w-full max-w-lg max-h-[80vh] overflow-y-auto">
          <h2 class="text-lg font-semibold text-text mb-4">Create Alert Rule</h2>
          <form @submit.prevent="createAlert" class="space-y-4">
            <div>
              <label class="block text-xs font-medium text-text-muted mb-1.5">Project</label>
              <select v-model="newAlert.projectId" class="input" required>
                <option value="">Select project...</option>
                <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
              </select>
            </div>
            <div>
              <label class="block text-xs font-medium text-text-muted mb-1.5">Rule Name</label>
              <input v-model="newAlert.name" class="input" placeholder="Production error alerts" required />
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium text-text-muted mb-1.5">Severity</label>
                <select v-model="newAlert.severity" class="input">
                  <option value="info">Info</option>
                  <option value="warning">Warning</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <div>
                <label class="block text-xs font-medium text-text-muted mb-1.5">Conditions</label>
                <div class="space-y-1">
                  <label class="flex items-center gap-2 text-xs text-text">
                    <input type="checkbox" value="new_issue" v-model="newAlert.conditions" class="rounded bg-surface" /> New Issue
                  </label>
                  <label class="flex items-center gap-2 text-xs text-text">
                    <input type="checkbox" value="re_opened" v-model="newAlert.conditions" class="rounded bg-surface" /> Re-opened
                  </label>
                  <label class="flex items-center gap-2 text-xs text-text">
                    <input type="checkbox" value="escalating" v-model="newAlert.conditions" class="rounded bg-surface" /> Escalating
                  </label>
                </div>
              </div>
            </div>

            <!-- Channels -->
            <div>
              <label class="block text-xs font-medium text-text-muted mb-2">Channels</label>
              <div class="space-y-3">
                <div v-for="(ch, i) in newAlert.channels" :key="i" class="bg-bg-dark rounded-lg p-3 space-y-2">
                  <div class="flex items-center justify-between">
                    <select v-model="ch.type" class="input w-auto text-xs">
                      <option value="telegram_chat">Telegram Chat</option>
                      <option value="telegram_dm">Telegram DM</option>
                      <option value="webhook">Webhook</option>
                    </select>
                    <button @click="newAlert.channels.splice(i, 1)" class="text-text-dim hover:text-error text-xs">×</button>
                  </div>
                  <div v-if="ch.type === 'telegram_chat'">
                    <input v-model="ch.config.chat_id" class="input text-xs" placeholder="Chat ID" />
                    <input v-model="ch.config.topic_id" class="input text-xs mt-1" placeholder="Topic ID (optional)" />
                  </div>
                  <div v-if="ch.type === 'telegram_dm'">
                    <input v-model="ch.config.user_id" class="input text-xs" placeholder="User ID" />
                  </div>
                  <div v-if="ch.type === 'webhook'">
                    <input v-model="ch.config.url" class="input text-xs" placeholder="https://..." />
                  </div>
                  <input v-model.number="ch.throttleSeconds" class="input text-xs" placeholder="Throttle (seconds)" type="number" />
                </div>
                <button type="button" @click="addChannel" class="btn-ghost btn-sm w-full justify-center text-xs">
                  <Icon name="ph:plus" /> Add Channel
                </button>
              </div>
            </div>

            <div v-if="error" class="text-xs text-error bg-error/10 rounded-lg px-3 py-2">{{ error }}</div>
            <div class="flex gap-2 justify-end">
              <button type="button" @click="showCreate = false" class="btn-secondary">Cancel</button>
              <button type="submit" class="btn-primary">Create</button>
            </div>
          </form>
        </div>
      </div>

      <!-- Alert Rules List -->
      <div v-if="rules.length === 0" class="card-3d text-center py-12">
        <p class="text-text-dim text-sm">No alert rules configured. Create one to get notified about errors.</p>
      </div>
      <div v-else class="space-y-3">
        <div v-for="rule in rules" :key="rule.id" class="card-3d">
          <div class="flex items-start justify-between">
            <div>
              <div class="flex items-center gap-2">
                <h3 class="text-sm font-semibold text-text">{{ rule.name }}</h3>
                <span class="badge text-[10px]" :class="rule.severity === 'critical' ? 'badge-critical' : rule.severity === 'warning' ? 'badge-warning' : 'badge-info'">
                  {{ rule.severity }}
                </span>
                <button @click="toggleRule(rule.id)" class="text-[10px]" :class="rule.enabled ? 'text-success' : 'text-text-dim'">
                  {{ rule.enabled ? 'Active' : 'Paused' }}
                </button>
              </div>
              <div class="flex items-center gap-2 mt-1 text-[10px] text-text-dim">
                <span v-for="c in rule.conditions" :key="c" class="badge badge-info">{{ c }}</span>
                <span>→</span>
                <span v-for="ch in rule.channels" :key="ch.id" class="text-text-muted">{{ ch.type }}</span>
              </div>
            </div>
            <button @click="deleteRule(rule.id)" class="btn-ghost btn-sm text-text-dim hover:text-error">
              <Icon name="ph:trash" />
            </button>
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

interface Project { id: string; name: string; }

const projects = ref<Project[]>([]);
const rules = ref<any[]>([]);
const showCreate = ref(false);
const error = ref('');

const newAlert = ref({
  projectId: '',
  name: '',
  severity: 'warning',
  conditions: ['new_issue'],
  channels: [] as any[],
});

const addChannel = () => {
  newAlert.value.channels.push({
    type: 'telegram_chat',
    config: {},
    throttleSeconds: 60,
  });
};

const fetchRules = async () => {
  const res = await fetch(`${config.public.apiUrl}/api/alerts`, {
    headers: { Authorization: `Bearer ${auth.token}` },
  });
  if (res.ok) {
    const data = await res.json();
    rules.value = data.rules || [];
  }
};

const createAlert = async () => {
  error.value = '';
  const res = await fetch(`${config.public.apiUrl}/api/alerts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
    body: JSON.stringify(newAlert.value),
  });
  if (res.ok) {
    showCreate.value = false;
    newAlert.value = { projectId: '', name: '', severity: 'warning', conditions: ['new_issue'], channels: [] };
    fetchRules();
  } else {
    error.value = (await res.json()).error || 'Failed to create alert';
  }
};

const toggleRule = async (id: string) => {
  await fetch(`${config.public.apiUrl}/api/alerts/${id}/toggle`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${auth.token}` },
  });
  fetchRules();
};

const deleteRule = async (id: string) => {
  await fetch(`${config.public.apiUrl}/api/alerts/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${auth.token}` },
  });
  fetchRules();
};

onMounted(async () => {
  await fetchRules();
  const res = await fetch(`${config.public.apiUrl}/api/projects?limit=100`, {
    headers: { Authorization: `Bearer ${auth.token}` },
  });
  if (res.ok) {
    const data = await res.json();
    projects.value = data.projects || [];
  }
});
</script>
