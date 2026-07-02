<template>
  <div class="flex min-h-screen items-center justify-center bg-bg-dark p-4">
    <div class="w-full max-w-md">
      <!-- Logo -->
      <div class="text-center mb-8">
        <div class="inline-flex items-center gap-3 mb-3">
          <div class="flex h-12 w-12 items-center justify-center rounded-lg bg-primary shadow-xl shadow-primary/25">
            <span class="text-white text-xl font-bold">H</span>
          </div>
        </div>
        <h1 class="text-2xl font-bold tracking-tight text-text">huyentry.io</h1>
        <p class="mt-1 text-sm text-text-muted">Self-hosted error monitoring</p>
      </div>

      <!-- Card -->
      <div class="card" v-if="!require2FA">
        <div class="mb-5 border-b border-surface-hover pb-4">
          <div class="eyebrow">Secure Console</div>
          <h2 class="mt-1 text-lg font-semibold text-text">Sign in</h2>
        </div>
        <form @submit.prevent="handleLogin" class="space-y-4">
          <div>
            <label class="block text-xs font-medium text-text-muted mb-1.5">Email</label>
            <input v-model="email" type="email" class="input" placeholder="admin@huyentry.local" required autofocus />
          </div>
          <div>
            <label class="block text-xs font-medium text-text-muted mb-1.5">Password</label>
            <input v-model="password" type="password" class="input" placeholder="••••••••" required />
          </div>
          <div v-if="error" class="text-xs text-error bg-error/10 rounded-lg px-3 py-2 border border-error/20">
            {{ error }}
          </div>
          <button type="submit" class="btn-primary w-full justify-center text-sm" :disabled="loading">
            <Icon v-if="loading" name="ph:spinner" class="animate-spin" />
            <span>{{ loading ? 'Signing in...' : 'Sign In' }}</span>
          </button>

          <!-- Divider -->
          <div class="flex items-center gap-3">
            <div class="flex-1 h-px bg-surface-hover"></div>
            <span class="text-xs text-text-dim">or</span>
            <div class="flex-1 h-px bg-surface-hover"></div>
          </div>

          <!-- OIDC Login -->
          <button type="button" @click="loginWithOIDC" class="btn-secondary w-full justify-center text-sm">
            <Icon name="ph:shield" class="text-lg" />
            <span>Sign in with {{ oidcProviderName }}</span>
          </button>
        </form>
      </div>

      <!-- 2FA Card -->
      <div class="card" v-else>
        <div class="text-center mb-4">
          <Icon name="ph:shield-check" class="text-3xl text-primary mx-auto mb-2" />
          <h2 class="text-lg font-semibold text-text">Two-Factor Authentication</h2>
          <p class="text-xs text-text-muted mt-1">Enter the code sent to {{ twoFAEmail }}</p>
        </div>
        <form @submit.prevent="handle2FA" class="space-y-4">
          <input v-model="twoFACode" class="input text-center text-lg tracking-[0.5em] font-mono"
                 placeholder="000000" maxlength="6" required autofocus />
          <div v-if="error" class="text-xs text-error bg-error/10 rounded-lg px-3 py-2 border border-error/20">{{ error }}</div>
          <button type="submit" class="btn-primary w-full justify-center text-sm" :disabled="loading">
            {{ loading ? 'Verifying...' : 'Verify' }}
          </button>
          <button type="button" @click="require2FA = false" class="btn-ghost w-full justify-center text-xs">
            Back to login
          </button>
        </form>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
const auth = useAuthStore();
const router = useRouter();
const config = useRuntimeConfig();

const email = ref('');
const password = ref('');
const error = ref('');
const loading = ref(false);
const require2FA = ref(false);
const twoFAEmail = ref('');
const twoFACode = ref('');
const oidcProviderName = computed(() => String(config.public.oidcProviderName || 'OIDC'));

async function handleLogin() {
  error.value = '';
  loading.value = true;
  try {
    const result = await auth.login(email.value, password.value);
    if (result.require2FA) {
      require2FA.value = true;
      twoFAEmail.value = result.email;
    } else if (auth.user?.mustChangePassword) {
      router.push('/change-password');
    } else {
      router.push('/dashboard');
    }
  } catch (e: any) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}

const handle2FA = async () => {
  error.value = '';
  loading.value = true;
  try {
    await auth.verify2FA(twoFAEmail.value, twoFACode.value);
    router.push('/dashboard');
  } catch (e: any) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}

const loginWithOIDC = async () => {
  error.value = '';
  let issuer = String(config.public.oidcIssuer || '');
  let clientId = String(config.public.oidcClientId || 'huyentry-web');

  try {
    const res = await fetch(`${config.public.apiUrl}/auth/oidc/config`);
    if (res.ok) {
      const oidc = await res.json();
      issuer = oidc.issuer || issuer;
      clientId = oidc.clientId || clientId;
    }
  } catch {}

  if (!issuer || !clientId) {
    error.value = 'OIDC provider is not configured';
    return;
  }

  const redirectUri = window.location.origin + '/oidc-callback';
  const authUrl = `${issuer}/protocol/openid-connect/auth?` +
    `client_id=${clientId}&` +
    `redirect_uri=${encodeURIComponent(redirectUri)}&` +
    `response_type=code&` +
    `scope=openid+profile+email`;
  window.location.href = authUrl;
};

definePageMeta({ layout: false });
</script>
