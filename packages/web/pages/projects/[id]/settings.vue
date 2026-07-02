<template>
  <NuxtLayout>
    <div class="p-6 space-y-6">
      <!-- Header -->
      <div class="flex items-center justify-between">
        <div>
          <div class="flex items-center gap-3 mb-1">
            <NuxtLink to="/projects" class="text-text-dim hover:text-text transition-colors">
              <Icon name="ph:arrow-left" class="text-lg" />
            </NuxtLink>
            <h1 class="text-2xl font-bold text-text">{{ project?.name || 'Project Settings' }}</h1>
          </div>
          <p class="text-sm text-text-muted ml-8">{{ project?.slug }}</p>
        </div>
      </div>

      <!-- Tabs -->
      <div class="flex gap-1 border-b border-surface-hover">
        <button
          v-for="tab in tabs"
          :key="tab.key"
          @click="activeTab = tab.key"
          class="px-4 py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px"
          :class="activeTab === tab.key
            ? 'border-primary text-primary-light'
            : 'border-transparent text-text-muted hover:text-text'"
        >
          <Icon :name="tab.icon" class="mr-2 inline" />
          {{ tab.label }}
        </button>
      </div>

      <!-- General Tab -->
      <div v-if="activeTab === 'general'" class="card-3d max-w-lg space-y-4">
        <h2 class="text-sm font-semibold text-text">General Settings</h2>
        <div>
          <label class="block text-xs font-medium text-text-muted mb-1.5">Project Name</label>
          <input v-model="form.name" class="input" placeholder="Project name" />
        </div>
        <div>
          <label class="block text-xs font-medium text-text-muted mb-1.5">Platform</label>
          <select v-model="form.platform" class="input">
            <option value="javascript">JavaScript / Vue / Nuxt</option>
            <option value="node">Node.js / Bun</option>
            <option value="python">Python</option>
            <option value="java">Spring Boot / Java</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-medium text-text-muted mb-1.5">Rate Limit (events/min)</label>
          <input v-model.number="form.rateLimitPerMin" type="number" class="input" min="1" />
        </div>
        <button @click="saveProject" class="btn-primary" :disabled="saving">
          {{ saving ? 'Saving...' : 'Save Changes' }}
        </button>
      </div>

      <!-- Source Maps Tab -->
      <div v-if="activeTab === 'sourcemaps'" class="space-y-6">
        <!-- Upload Area -->
        <div class="card-3d">
          <h2 class="text-sm font-semibold text-text mb-1">Upload Source Maps</h2>
          <p class="text-xs text-text-muted mb-4">
            Upload .map files to enable readable stack traces. Files are associated with a release version.
          </p>

          <div class="space-y-4">
            <div>
              <label class="block text-xs font-medium text-text-muted mb-1.5">Release Version</label>
              <input
                v-model="uploadRelease"
                class="input max-w-sm"
                placeholder="e.g. 1.0.0, v2.5.1, or commit hash"
              />
            </div>

            <!-- Drag & Drop Zone -->
            <div
              class="border-2 border-dashed rounded-xl p-8 text-center transition-all cursor-pointer"
              :class="isDragging
                ? 'border-primary bg-primary/5'
                : 'border-surface-hover hover:border-primary/30 hover:bg-surface/30'"
              @dragover.prevent="isDragging = true"
              @dragleave.prevent="isDragging = false"
              @drop.prevent="handleDrop"
              @click="fileInput?.click()"
            >
              <input
                ref="fileInput"
                type="file"
                multiple
                accept=".map"
                class="hidden"
                @change="handleFileSelect"
              />
              <Icon name="ph:cloud-arrow-up" class="text-3xl text-text-dim mb-3 mx-auto block" />
              <p class="text-sm text-text-muted mb-1">Drop .map files here</p>
              <p class="text-xs text-text-dim">or click to browse</p>
            </div>

            <!-- Selected Files List -->
            <div v-if="selectedFiles.length > 0" class="space-y-2">
              <div class="flex items-center justify-between">
                <span class="text-xs text-text-muted">{{ selectedFiles.length }} file(s) selected</span>
                <button @click="clearFiles" class="text-xs text-text-dim hover:text-text transition-colors">Clear</button>
              </div>
              <div class="bg-bg-dark rounded-lg p-3 max-h-32 overflow-y-auto space-y-1">
                <div
                  v-for="(file, i) in selectedFiles"
                  :key="i"
                  class="flex items-center gap-2 text-xs text-text-muted font-mono"
                >
                  <Icon name="ph:map-pin" class="text-primary-light flex-shrink-0" />
                  <span class="truncate">{{ file.name }}</span>
                  <span class="text-text-dim flex-shrink-0">({{ formatFileSize(file.size) }})</span>
                </div>
              </div>
              <button @click="uploadFiles" class="btn-primary" :disabled="uploading || !uploadRelease">
                <Icon v-if="uploading" name="ph:spinner" class="animate-spin" />
                <Icon v-else name="ph:upload" />
                {{ uploading ? 'Uploading...' : 'Upload Source Maps' }}
              </button>
            </div>
          </div>

          <!-- Upload Result -->
          <div v-if="uploadResult" class="mt-4">
            <div v-if="uploadResult.uploaded?.length" class="bg-success/10 border border-success/20 rounded-lg p-3 text-xs text-success">
              ✓ Uploaded {{ uploadResult.uploaded.length }} file(s)
            </div>
            <div v-if="uploadResult.errors?.length" class="bg-error/10 border border-error/20 rounded-lg p-3 mt-2 text-xs text-error">
              <div v-for="err in uploadResult.errors" :key="err.filename">
                ✗ {{ err.filename }}: {{ err.error }}
              </div>
            </div>
          </div>
        </div>

        <!-- Releases List -->
        <div class="card-3d">
          <div class="flex items-center justify-between mb-4">
            <h2 class="text-sm font-semibold text-text">Release Source Maps</h2>
            <button @click="fetchReleases" class="btn-ghost btn-sm">
              <Icon name="ph:arrows-clockwise" />
              Refresh
            </button>
          </div>

          <div v-if="loading" class="text-center py-8 text-text-dim text-sm">Loading...</div>

          <div v-else-if="releases.length === 0" class="text-center py-8">
            <Icon name="ph:map-pin" class="text-3xl text-text-dim mb-2 mx-auto block" />
            <p class="text-sm text-text-muted">No source maps uploaded yet</p>
          </div>

          <div v-else class="space-y-2">
            <div
              v-for="rel in releases"
              :key="rel.release"
              class="flex items-center justify-between bg-bg-dark rounded-lg px-4 py-3 hover:bg-surface/30 transition-colors"
            >
              <div class="flex items-center gap-3">
                <div class="w-8 h-8 bg-primary/10 rounded-lg flex items-center justify-center">
                  <Icon name="ph:map-pin" class="text-primary-light" />
                </div>
                <div>
                  <div class="text-sm font-medium text-text font-mono">{{ rel.release }}</div>
                  <div class="text-xs text-text-muted">{{ rel.count }} file(s) · {{ formatDate(rel.createdAt) }}</div>
                </div>
              </div>
              <button
                @click="deleteRelease(rel.release)"
                class="btn-ghost btn-sm text-error hover:bg-error/10"
                :disabled="deleting === rel.release"
              >
                <Icon v-if="deleting === rel.release" name="ph:spinner" class="animate-spin" />
                <Icon v-else name="ph:trash" />
                {{ deleting === rel.release ? 'Deleting...' : 'Delete' }}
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
const route = useRoute();
const config = useRuntimeConfig();
const auth = useAuthStore();

const projectId = route.params.id as string;

interface Project { id: string; name: string; slug: string; platform: string; rateLimitPerMin: number; }
interface Release { release: string; count: number; createdAt: string; }
interface UploadResult { uploaded?: Array<{ filename: string; release: string }>; errors?: Array<{ filename: string; error: string }>; count: number; }

// ── State ──
const activeTab = ref('sourcemaps');
const tabs = [
  { key: 'general', label: 'General', icon: 'ph:gear' },
  { key: 'sourcemaps', label: 'Source Maps', icon: 'ph:map-pin' },
];

// General
const project = ref<Project | null>(null);
const form = ref({ name: '', platform: 'javascript', rateLimitPerMin: 1000 });
const saving = ref(false);

// Source Maps
const uploadRelease = ref('');
const selectedFiles = ref<File[]>([]);
const isDragging = ref(false);
const uploading = ref(false);
const uploadResult = ref<UploadResult | null>(null);
const releases = ref<Release[]>([]);
const loading = ref(false);
const deleting = ref<string | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);

// ── Fetch Project ──
const fetchProject = async () => {
  const res = await fetch(`${config.public.apiUrl}/api/projects/${projectId}`, {
    headers: { Authorization: `Bearer ${auth.token}` },
  });
  if (res.ok) {
    const data = await res.json();
    project.value = data;
    form.value = { name: data.name, platform: data.platform || 'javascript', rateLimitPerMin: data.rateLimitPerMin };
  }
};

const saveProject = async () => {
  saving.value = true;
  try {
    const res = await fetch(`${config.public.apiUrl}/api/projects/${projectId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
      body: JSON.stringify(form.value),
    });
    if (res.ok) {
      project.value = { ...project.value!, ...form.value };
    }
  } finally {
    saving.value = false;
  }
};

// ── Fetch Releases ──
const fetchReleases = async () => {
  loading.value = true;
  try {
    const res = await fetch(`${config.public.apiUrl}/api/projects/${projectId}/sourcemaps`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    if (res.ok) {
      const data = await res.json();
      releases.value = data.releases || [];
    }
  } finally {
    loading.value = false;
  }
};

// ── File Handling ──
const handleFileSelect = (e: Event) => {
  const files = (e.target as HTMLInputElement).files;
  if (files) {
    for (const file of Array.from(files)) {
      if (file.name.endsWith('.map') && !selectedFiles.value.some(f => f.name === file.name)) {
        selectedFiles.value.push(file);
      }
    }
  }
};

const handleDrop = (e: DragEvent) => {
  isDragging.value = false;
  const files = e.dataTransfer?.files;
  if (files) {
    for (const file of Array.from(files)) {
      if (file.name.endsWith('.map') && !selectedFiles.value.some(f => f.name === file.name)) {
        selectedFiles.value.push(file);
      }
    }
  }
};

const clearFiles = () => {
  selectedFiles.value = [];
  uploadResult.value = null;
  if (fileInput.value) fileInput.value.value = '';
};

const uploadFiles = async () => {
  if (!uploadRelease.value || selectedFiles.value.length === 0) return;
  uploading.value = true;
  uploadResult.value = null;

  try {
    const formData = new FormData();
    formData.append('release', uploadRelease.value);
    for (const file of selectedFiles.value) {
      formData.append('files', file);
    }

    const res = await fetch(`${config.public.apiUrl}/api/projects/${projectId}/sourcemaps`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auth.token}` },
      body: formData,
    });

    const data = await res.json();
    uploadResult.value = data;

    if (res.ok && data.count > 0) {
      selectedFiles.value = [];
      if (fileInput.value) fileInput.value.value = '';
      fetchReleases();
    }
  } catch (err: any) {
    uploadResult.value = { count: 0, errors: [{ filename: 'network', error: err.message }] };
  } finally {
    uploading.value = false;
  }
};

const deleteRelease = async (release: string) => {
  if (!confirm(`Delete all source maps for release "${release}"?`)) return;
  deleting.value = release;

  try {
    const res = await fetch(`${config.public.apiUrl}/api/projects/${projectId}/sourcemaps/${encodeURIComponent(release)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    if (res.ok) {
      fetchReleases();
    }
  } finally {
    deleting.value = null;
  }
};

// ── Helpers ──
const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const formatDate = (d: string) => new Date(d).toLocaleDateString();

onMounted(() => {
  fetchProject();
  fetchReleases();
});
</script>

<style scoped>
.animate-spin {
  animation: spin 1s linear infinite;
}
@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
</style>
