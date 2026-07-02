<template>
  <div class="min-h-screen flex items-center justify-center bg-bg-dark p-4">
    <div class="w-full max-w-md card-3d">
      <h1 class="text-xl font-bold text-text text-center mb-1">Change Password</h1>
      <p class="text-sm text-text-muted text-center mb-6">You must change your password before continuing</p>
      <form @submit.prevent="handleChange" class="space-y-4">
        <div>
          <label class="block text-xs font-medium text-text-muted mb-1.5">Current Password</label>
          <input v-model="currentPassword" type="password" class="input" required />
        </div>
        <div>
          <label class="block text-xs font-medium text-text-muted mb-1.5">New Password</label>
          <input v-model="newPassword" type="password" class="input" required minlength="8" />
        </div>
        <div v-if="error" class="text-xs text-error bg-error/10 rounded-lg px-3 py-2">{{ error }}</div>
        <button type="submit" class="btn-primary w-full justify-center" :disabled="loading">
          {{ loading ? 'Changing...' : 'Change Password' }}
        </button>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
definePageMeta({ layout: false });
const auth = useAuthStore();
const config = useRuntimeConfig();
const router = useRouter();

const currentPassword = ref('');
const newPassword = ref('');
const error = ref('');
const loading = ref(false);

const handleChange = async () => {
  error.value = '';
  loading.value = true;
  try {
    const res = await fetch(`${config.public.apiUrl}/auth/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
      body: JSON.stringify({ currentPassword: currentPassword.value, newPassword: newPassword.value }),
    });
    if (res.ok) {
      await auth.fetchUser();
      router.push('/dashboard');
    } else {
      error.value = (await res.json()).error || 'Failed';
    }
  } catch (e: any) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
};
</script>
