<template>
  <div class="min-h-screen flex items-center justify-center bg-bg-dark">
    <div class="text-center">
      <Icon name="ph:spinner" class="text-3xl text-primary animate-spin mx-auto mb-4" />
      <p class="text-text-muted text-sm">Signing in via Keycloak...</p>
      <p v-if="error" class="text-error text-xs mt-2">{{ error }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
definePageMeta({ layout: false });

const config = useRuntimeConfig();
const auth = useAuthStore();
const router = useRouter();
const error = ref('');

onMounted(async () => {
  const urlParams = new URLSearchParams(window.location.search);
  const code = urlParams.get('code');

  if (!code) {
    error.value = 'No authorization code received';
    setTimeout(() => router.push('/login'), 3000);
    return;
  }

  try {
    const res = await fetch(`${config.public.apiUrl}/auth/oidc/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code,
        redirect_uri: window.location.origin + '/oidc-callback',
      }),
    });

    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || 'OIDC login failed');
    }

    const data = await res.json();
    auth.token = data.token;
    auth.user = data.user;
    localStorage.setItem('huyentry_token', data.token);

    if (data.user.mustChangePassword) {
      router.push('/change-password');
    } else {
      router.push('/dashboard');
    }
  } catch (e: any) {
    error.value = e.message;
    setTimeout(() => router.push('/login'), 3000);
  }
});
</script>
