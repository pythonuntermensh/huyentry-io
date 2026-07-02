<template>
  <NuxtLayout>
    <div class="p-6 space-y-6">
      <!-- Header with Time Range Selector -->
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 class="text-2xl font-bold text-text">Dashboard</h1>
          <p class="text-sm text-text-muted mt-1">{{ selectedProject?.name || 'All Projects' }}</p>
        </div>
        <div class="flex items-center gap-3">
          <div class="flex items-center gap-1 bg-surface rounded-lg p-1">
            <button
              v-for="range in timeRanges"
              :key="range.value"
              class="px-3 py-1.5 rounded-md text-xs font-medium transition-all duration-200"
              :class="timeRange === range.value
                ? 'bg-primary text-white shadow shadow-primary/20'
                : 'text-text-muted hover:text-text hover:bg-surface-hover'"
              @click="timeRange = range.value"
            >
              {{ range.label }}
            </button>
          </div>
          <!-- Live connection indicator -->
          <span
            class="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-full border transition-colors duration-300"
            :class="liveConnected
              ? 'bg-success/10 border-success/30 text-success'
              : 'bg-surface-hover border-surface-hover/50 text-text-dim'"
          >
            <span class="relative flex h-2 w-2">
              <span
                class="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75"
                :class="liveConnected ? 'bg-success' : 'animate-none opacity-0'"
              />
              <span
                class="relative inline-flex rounded-full h-2 w-2"
                :class="liveConnected ? 'bg-success' : 'bg-text-dim'"
              />
            </span>
            {{ liveConnected ? 'Live' : 'Offline' }}
          </span>
        </div>
      </div>

      <!-- Toast notification for new issues -->
      <Transition name="toast">
        <div
          v-if="showToast"
          class="fixed top-4 right-4 z-50 card-3d bg-surface border border-primary/30 shadow-lg max-w-sm"
        >
          <div class="flex items-start gap-3 p-4">
            <div class="w-8 h-8 bg-primary/20 rounded-lg flex items-center justify-center flex-shrink-0">
              <Icon name="ph:bug" class="text-primary text-sm" />
            </div>
            <div class="flex-1 min-w-0">
              <p class="text-sm font-medium text-text">New Issue Detected</p>
              <p class="text-xs text-text-dim mt-0.5 truncate">{{ toastIssue?.title }}</p>
              <p class="text-[10px] text-text-dim mt-1">{{ toastIssue?.lastSeen ? timeAgo(toastIssue.lastSeen) : '' }}</p>
            </div>
            <button @click="showToast = false" class="text-text-dim hover:text-text transition-colors flex-shrink-0">
              <Icon name="ph:x" class="text-sm" />
            </button>
          </div>
        </div>
      </Transition>

      <!-- Stats Grid -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="card-3d">
          <div class="flex items-center justify-between mb-3">
            <span class="text-xs font-medium text-text-muted uppercase tracking-wider">Unresolved</span>
            <div class="w-8 h-8 bg-error/20 rounded-lg flex items-center justify-center">
              <Icon name="ph:bug" class="text-error" />
            </div>
          </div>
          <div class="text-3xl font-bold text-text">{{ stats.unresolved }}</div>
          <div class="text-xs text-text-dim mt-1">issues need attention</div>
        </div>

        <div class="card-3d">
          <div class="flex items-center justify-between mb-3">
            <span class="text-xs font-medium text-text-muted uppercase tracking-wider">Resolved</span>
            <div class="w-8 h-8 bg-success/20 rounded-lg flex items-center justify-center">
              <Icon name="ph:check-circle" class="text-success" />
            </div>
          </div>
          <div class="text-3xl font-bold text-text">{{ stats.resolved }}</div>
          <div class="text-xs text-text-dim mt-1">issues fixed</div>
        </div>

        <div class="card-3d">
          <div class="flex items-center justify-between mb-3">
            <span class="text-xs font-medium text-text-muted uppercase tracking-wider">Escalating</span>
            <div class="w-8 h-8 bg-warning/20 rounded-lg flex items-center justify-center">
              <Icon name="ph:trend-up" class="text-warning" />
            </div>
          </div>
          <div class="text-3xl font-bold text-text">{{ stats.escalating }}</div>
          <div class="text-xs text-text-dim mt-1">growing in frequency</div>
        </div>

        <div class="card-3d">
          <div class="flex items-center justify-between mb-3">
            <span class="text-xs font-medium text-text-muted uppercase tracking-wider">Events ({{ timeRange }})</span>
            <div class="w-8 h-8 bg-primary/20 rounded-lg flex items-center justify-center">
              <Icon name="ph:chart-bar" class="text-primary" />
            </div>
          </div>
          <div class="text-3xl font-bold text-text">{{ formatNumber(stats.totalEvents) }}</div>
          <div class="text-xs text-text-dim mt-1">total error events</div>
        </div>
      </div>

      <!-- Charts Row 1: Error Volume + Issues by Status -->
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <!-- Error Volume Over Time -->
        <div class="card-3d lg:col-span-2">
          <h2 class="text-sm font-semibold text-text mb-4 flex items-center gap-2">
            <Icon name="ph:chart-line" class="text-primary" />
            Error Volume Over Time
          </h2>
          <div class="relative" style="height: 320px">
            <div ref="volumeChartRef" class="w-full h-full"></div>
            <div v-if="!volumeChartReady" class="absolute inset-0 flex items-center justify-center bg-bg/50 rounded-xl">
              <Icon name="ph:spinner" class="animate-spin text-text-dim text-2xl" />
            </div>
          </div>
        </div>

        <!-- Issues by Status (Donut) -->
        <div class="card-3d">
          <h2 class="text-sm font-semibold text-text mb-4 flex items-center gap-2">
            <Icon name="ph:chart-pie" class="text-primary" />
            Issues by Status
          </h2>
          <div class="relative" style="height: 280px">
            <div ref="statusChartRef" class="w-full h-full"></div>
            <div v-if="!statusChartReady" class="absolute inset-0 flex items-center justify-center bg-bg/50 rounded-xl">
              <Icon name="ph:spinner" class="animate-spin text-text-dim text-2xl" />
            </div>
          </div>
          <!-- Legend -->
          <div class="flex flex-wrap gap-3 mt-2 justify-center">
            <div v-for="item in statusLegend" :key="item.name" class="flex items-center gap-1.5 text-xs">
              <span class="w-2.5 h-2.5 rounded-full" :style="{ background: item.color }"></span>
              <span class="text-text-muted">{{ item.name }}</span>
              <span class="text-text font-medium">{{ item.value }}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Charts Row 2: Top Issues + Errors by Environment -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <!-- Top Issues Bar Chart -->
        <div class="card-3d">
          <h2 class="text-sm font-semibold text-text mb-4 flex items-center gap-2">
            <Icon name="ph:bug" class="text-error" />
            Top Issues by Event Count
          </h2>
          <div class="relative" style="height: 300px">
            <div ref="topIssuesChartRef" class="w-full h-full"></div>
            <div v-if="!topIssuesChartReady" class="absolute inset-0 flex items-center justify-center bg-bg/50 rounded-xl">
              <Icon name="ph:spinner" class="animate-spin text-text-dim text-2xl" />
            </div>
          </div>
        </div>

        <!-- Errors by Environment -->
        <div class="card-3d">
          <h2 class="text-sm font-semibold text-text mb-4 flex items-center gap-2">
            <Icon name="ph:globe" class="text-primary-light" />
            Errors by Environment
          </h2>
          <div class="relative" style="height: 300px">
            <div ref="envChartRef" class="w-full h-full"></div>
            <div v-if="!envChartReady" class="absolute inset-0 flex items-center justify-center bg-bg/50 rounded-xl">
              <Icon name="ph:spinner" class="animate-spin text-text-dim text-2xl" />
            </div>
          </div>
        </div>
      </div>

      <!-- Top Issues Table (compact list) -->
      <div class="card-3d">
        <h2 class="text-sm font-semibold text-text mb-4">Recent Issues</h2>
        <div v-if="issues.length === 0" class="text-center py-8 text-text-dim text-sm">
          No issues found. Start tracking errors by installing the SDK.
        </div>
        <div v-else class="space-y-1">
          <div
            v-for="issue in issues.slice(0, 10)"
            :key="issue.id"
            class="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-surface-hover transition-colors cursor-pointer"
            @click="navigateTo(`/issues/${issue.id}`)"
          >
            <span class="text-[10px] font-mono text-text-dim w-20 truncate">{{ issue.fingerprint.slice(0, 8) }}</span>
            <div class="flex-1 min-w-0">
              <div class="text-sm text-text truncate">{{ issue.title }}</div>
              <div class="text-[10px] text-text-dim">{{ timeAgo(issue.lastSeen) }}</div>
            </div>
            <span class="badge" :class="statusBadge(issue.status)">{{ issue.status }}</span>
            <span class="text-xs text-text-dim font-mono">{{ issue.eventCount }}</span>
          </div>
        </div>
      </div>
    </div>
  </NuxtLayout>
</template>

<script setup lang="ts">
import * as echarts from 'echarts';

const config = useRuntimeConfig();
const auth = useAuthStore();

definePageMeta({ middleware: 'auth' });

// ── WebSocket ──
const { connected: liveConnected, lastEvent } = useWebSocket();
const showToast = ref(false);
const toastIssue = ref<Record<string, unknown> | null>(null);
let toastTimer: ReturnType<typeof setTimeout> | null = null;

watch(lastEvent, (event) => {
  if (event?.type === 'new_issue' && event.issue) {
    toastIssue.value = event.issue as Record<string, unknown>;
    showToast.value = true;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      showToast.value = false;
    }, 6000);
  }
});

// ── Types ──
interface Issue {
  id: string; fingerprint: string; title: string; status: string;
  eventCount: number; lastSeen: string; priority: number | null;
}

interface Project { id: string; name: string; slug: string; }

interface AnalyticsData {
  events_by_day: { date: string; count: number }[];
  events_by_hour: { hour: string; count: number }[];
  top_issues: { title: string; count: number }[];
  by_environment: { env: string; count: number }[];
}

// ── State ──
const issues = ref<Issue[]>([]);
const selectedProject = ref<Project | null>(null);
const stats = ref({ unresolved: 0, resolved: 0, ignored: 0, escalating: 0, totalEvents: 0 });
const analytics = ref<AnalyticsData>({
  events_by_day: [],
  events_by_hour: [],
  top_issues: [],
  by_environment: [],
});

const timeRanges = [
  { label: 'Last 24h', value: '24h' },
  { label: '7 days', value: '7d' },
  { label: '30 days', value: '30d' },
];
const timeRange = ref('7d');

// ── Chart Refs ──
const volumeChartRef = ref<HTMLElement | null>(null);
const statusChartRef = ref<HTMLElement | null>(null);
const topIssuesChartRef = ref<HTMLElement | null>(null);
const envChartRef = ref<HTMLElement | null>(null);

const volumeChartReady = ref(false);
const statusChartReady = ref(false);
const topIssuesChartReady = ref(false);
const envChartReady = ref(false);

let volumeChart: echarts.ECharts | null = null;
let statusChart: echarts.ECharts | null = null;
let topIssuesChart: echarts.ECharts | null = null;
let envChart: echarts.ECharts | null = null;

// ── Chart Theme (Dark) ──
const chartTextColor = '#8B7EA8';
const chartAxisColor = '#3A2955';
const chartGridColor = '#2D1F42';

const statusBadge = (s: string) => ({
  unresolved: 'badge-error', resolved: 'badge-success',
  ignored: 'badge-info', escalating: 'badge-warning',
}[s] || 'badge-info');

const formatNumber = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
const timeAgo = (d: string) => {
  const diff = Date.now() - new Date(d).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
};

// ── Status Legend (for donut chart) ──
const statusLegend = computed(() => [
  { name: 'Unresolved', color: '#E35B5B', value: stats.value.unresolved },
  { name: 'Resolved', color: '#44B78B', value: stats.value.resolved },
  { name: 'Ignored', color: '#6C5FC7', value: stats.value.ignored },
  { name: 'Escalating', color: '#E8B347', value: stats.value.escalating },
]);

// ── Fetch Data ──
async function fetchData() {
  try {
    const projectParam = selectedProject.value?.id
      ? `&projectId=${selectedProject.value.id}`
      : '';

    const [issuesRes, statsRes, analyticsRes] = await Promise.all([
      fetch(`${config.public.apiUrl}/api/issues?limit=20${projectParam}`, {
        headers: { Authorization: `Bearer ${auth.token}` },
      }),
      fetch(`${config.public.apiUrl}/api/issues/stats/overview${projectParam ? `?projectId=${selectedProject.value!.id}` : ''}`, {
        headers: { Authorization: `Bearer ${auth.token}` },
      }),
      fetch(`${config.public.apiUrl}/api/analytics/overview?since=${timeRange.value}${projectParam}`, {
        headers: { Authorization: `Bearer ${auth.token}` },
      }),
    ]);

    if (issuesRes.ok) {
      const data = await issuesRes.json();
      issues.value = data.issues || [];
    }
    if (statsRes.ok) {
      const data = await statsRes.json();
      stats.value = {
        unresolved: data.unresolved || 0,
        resolved: data.resolved || 0,
        ignored: data.ignored || 0,
        escalating: data.escalating || 0,
        totalEvents: data.totalEvents30d || data.totalEvents || 0,
      };
    }
    if (analyticsRes.ok) {
      analytics.value = await analyticsRes.json();
    }
  } catch {}
}

// ── Render Volume Chart (Line) ──
function renderVolumeChart() {
  if (!volumeChartRef.value) return;
  if (!volumeChart) {
    volumeChart = echarts.init(volumeChartRef.value, null, {
      renderer: 'svg',
    });
  }

  // Use daily data for 7d/30d, hourly for 24h
  const is24h = timeRange.value === '24h';
  const seriesData = is24h
    ? analytics.value.events_by_hour.map(d => ({
        value: [d.hour, d.count],
      }))
    : analytics.value.events_by_day.map(d => ({
        value: [d.date, d.count],
      }));

  const dateFormatter = is24h
    ? (value: string) => {
        const d = new Date(value);
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      }
    : (value: string) => {
        const d = new Date(value);
        return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
      };

  volumeChart.setOption({
    backgroundColor: 'transparent',
    textStyle: { color: chartTextColor },
    tooltip: {
      trigger: 'axis',
      backgroundColor: 'rgba(45, 31, 66, 0.95)',
      borderColor: chartAxisColor,
      textStyle: { color: '#E5DDEF', fontSize: 12 },
      formatter: (params: any) => {
        const p = Array.isArray(params) ? params[0] : params;
        const label = is24h
          ? new Date(p.value[0]).toLocaleString()
          : p.value[0];
        return `<strong>${label}</strong><br/>Events: <b>${p.value[1]}</b>`;
      },
    },
    grid: { left: 50, right: 20, top: 20, bottom: 40 },
    xAxis: {
      type: 'time',
      axisLine: { lineStyle: { color: chartAxisColor } },
      axisTick: { show: false },
      axisLabel: {
        color: chartTextColor,
        fontSize: 11,
        formatter: dateFormatter,
      },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: chartTextColor, fontSize: 11 },
      splitLine: { lineStyle: { color: chartAxisColor, type: 'dashed' } },
    },
    series: [{
      type: 'line',
      data: seriesData,
      smooth: true,
      symbol: 'circle',
      symbolSize: 4,
      lineStyle: {
        color: '#6C5FC7',
        width: 2,
        shadowColor: 'rgba(108, 95, 199, 0.4)',
        shadowBlur: 10,
      },
      itemStyle: {
        color: '#6C5FC7',
        borderColor: '#8B7DE0',
        borderWidth: 2,
      },
      areaStyle: {
        color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
          { offset: 0, color: 'rgba(108, 95, 199, 0.25)' },
          { offset: 1, color: 'rgba(108, 95, 199, 0.02)' },
        ]),
      },
    }],
  }, true);

  volumeChartReady.value = seriesData.length > 0 || analytics.value.events_by_day.length > 0;
}

// ── Render Status Donut Chart ──
function renderStatusChart() {
  if (!statusChartRef.value) return;
  if (!statusChart) {
    statusChart = echarts.init(statusChartRef.value, null, { renderer: 'svg' });
  }

  const data = [
    { value: stats.value.unresolved, name: 'Unresolved', itemStyle: { color: '#E35B5B' } },
    { value: stats.value.resolved, name: 'Resolved', itemStyle: { color: '#44B78B' } },
    { value: stats.value.ignored, name: 'Ignored', itemStyle: { color: '#6C5FC7' } },
    { value: stats.value.escalating, name: 'Escalating', itemStyle: { color: '#E8B347' } },
  ];

  statusChart.setOption({
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'item',
      backgroundColor: 'rgba(45, 31, 66, 0.95)',
      borderColor: chartAxisColor,
      textStyle: { color: '#E5DDEF', fontSize: 12 },
      formatter: '{b}: {c} ({d}%)',
    },
    series: [{
      type: 'pie',
      radius: ['55%', '80%'],
      center: ['50%', '48%'],
      avoidLabelOverlap: false,
      itemStyle: {
        borderColor: '#1A112A',
        borderWidth: 3,
        borderRadius: 6,
      },
      label: { show: false },
      emphasis: {
        label: { show: true, color: '#E5DDEF', fontSize: 14, fontWeight: 'bold' },
        scaleSize: 8,
      },
      data,
    }],
  }, true);

  statusChartReady.value = true;
}

// ── Render Top Issues Bar Chart ──
function renderTopIssuesChart() {
  if (!topIssuesChartRef.value) return;
  if (!topIssuesChart) {
    topIssuesChart = echarts.init(topIssuesChartRef.value, null, { renderer: 'svg' });
  }

  const data = analytics.value.top_issues.map(i => ({
    value: i.count,
    name: i.title,
  }));

  if (data.length === 0) {
    topIssuesChartReady.value = true;
    return;
  }

  const names = data.map(d => {
    const t = d.name;
    return t.length > 35 ? t.slice(0, 35) + '...' : t;
  });

  topIssuesChart.setOption({
    backgroundColor: 'transparent',
    textStyle: { color: chartTextColor },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      backgroundColor: 'rgba(45, 31, 66, 0.95)',
      borderColor: chartAxisColor,
      textStyle: { color: '#E5DDEF', fontSize: 12 },
    },
    grid: { left: 10, right: 20, top: 10, bottom: 20, containLabel: true },
    xAxis: {
      type: 'value',
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: chartTextColor, fontSize: 11 },
      splitLine: { lineStyle: { color: chartAxisColor, type: 'dashed' } },
    },
    yAxis: {
      type: 'category',
      data: names.reverse(),
      inverse: true,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: chartTextColor,
        fontSize: 11,
        width: 140,
        overflow: 'truncate',
      },
    },
    series: [{
      type: 'bar',
      data: data.reverse().map(d => ({
        value: d.value,
        itemStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 1, 0, [
            { offset: 0, color: 'rgba(108, 95, 199, 0.6)' },
            { offset: 1, color: '#8B7DE0' },
          ]),
          borderRadius: [0, 6, 6, 0],
        },
      })),
      barWidth: 16,
      emphasis: {
        itemStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 1, 0, [
            { offset: 0, color: '#7D6FD8' },
            { offset: 1, color: '#9B8EF0' },
          ]),
        },
      },
    }],
  }, true);

  topIssuesChartReady.value = true;
}

// ── Render Environment Bar Chart ──
function renderEnvChart() {
  if (!envChartRef.value) return;
  if (!envChart) {
    envChart = echarts.init(envChartRef.value, null, { renderer: 'svg' });
  }

  const data = analytics.value.by_environment;
  if (data.length === 0) {
    envChartReady.value = true;
    return;
  }

  const envColors: Record<string, string> = {
    production: '#E35B5B',
    staging: '#E8B347',
    development: '#44B78B',
    testing: '#6C5FC7',
  };

  envChart.setOption({
    backgroundColor: 'transparent',
    textStyle: { color: chartTextColor },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      backgroundColor: 'rgba(45, 31, 66, 0.95)',
      borderColor: chartAxisColor,
      textStyle: { color: '#E5DDEF', fontSize: 12 },
    },
    grid: { left: 10, right: 20, top: 10, bottom: 20, containLabel: true },
    xAxis: {
      type: 'category',
      data: data.map(d => d.env),
      axisLine: { lineStyle: { color: chartAxisColor } },
      axisTick: { show: false },
      axisLabel: { color: chartTextColor, fontSize: 11 },
    },
    yAxis: {
      type: 'value',
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: chartTextColor, fontSize: 11 },
      splitLine: { lineStyle: { color: chartAxisColor, type: 'dashed' } },
    },
    series: [{
      type: 'bar',
      data: data.map(d => ({
        value: d.count,
        itemStyle: {
          color: envColors[d.env.toLowerCase()] || '#6C5FC7',
          borderRadius: [6, 6, 0, 0],
        },
      })),
      barWidth: 44,
      emphasis: {
        itemStyle: { opacity: 0.85 },
      },
    }],
  }, true);

  envChartReady.value = true;
}

// ── Render All Charts ──
function renderAllCharts() {
  renderVolumeChart();
  renderStatusChart();
  renderTopIssuesChart();
  renderEnvChart();
}

// ── Watchers & Lifecycle ──
watch(timeRange, () => {
  fetchData().then(() => {
    nextTick(() => renderAllCharts());
  });
});

watch(analytics, () => {
  nextTick(() => renderAllCharts());
}, { deep: true });

onMounted(async () => {
  await fetchData();
  await nextTick();
  renderAllCharts();

  // Resize charts on window resize
  window.addEventListener('resize', () => {
    volumeChart?.resize();
    statusChart?.resize();
    topIssuesChart?.resize();
    envChart?.resize();
  });
});

onUnmounted(() => {
  volumeChart?.dispose();
  statusChart?.dispose();
  topIssuesChart?.dispose();
  envChart?.dispose();
  if (toastTimer) clearTimeout(toastTimer);
});
</script>

<style scoped>
.toast-enter-active,
.toast-leave-active {
  transition: all 0.35s ease;
}
.toast-enter-from {
  opacity: 0;
  transform: translateX(40px) scale(0.96);
}
.toast-leave-to {
  opacity: 0;
  transform: translateX(40px) scale(0.96);
}
</style>
