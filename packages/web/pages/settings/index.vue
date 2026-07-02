<template>
  <NuxtLayout>
    <div class="p-6 space-y-6">
      <h1 class="text-2xl font-bold text-text">Settings</h1>

      <!-- Profile -->
      <div class="card-3d max-w-lg">
        <h2 class="text-sm font-semibold text-text mb-4">Profile</h2>
        <div class="space-y-3">
          <div>
            <label class="block text-xs font-medium text-text-muted mb-1.5">Email</label>
            <input :value="auth.user?.email" class="input" disabled />
          </div>
          <div>
            <label class="block text-xs font-medium text-text-muted mb-1.5">Role</label>
            <input :value="auth.user?.role" class="input" disabled />
          </div>
        </div>
      </div>

      <!-- Telegram Bot (superadmin only) -->
      <div v-if="auth.isSuperadmin" class="card-3d max-w-lg">
        <h2 class="text-sm font-semibold text-text mb-4">Telegram Bot</h2>
        <p class="text-xs text-text-muted mb-3">
          Set the bot token for Telegram alerts. Get it from <a href="https://t.me/BotFather" target="_blank" class="text-primary-light underline">@BotFather</a>.
          The bot must be added to the target chats before it can send messages.
        </p>
        <div class="flex gap-2">
          <input v-model="telegramToken" class="input flex-1" placeholder="123456:ABC-DEF1234ghikl..." />
          <button @click="saveTelegramToken" class="btn-primary" :disabled="!telegramToken || saving">
            {{ saving ? 'Saving...' : 'Save' }}
          </button>
        </div>
        <div v-if="savedMsg" class="text-xs text-success mt-2">{{ savedMsg }}</div>
      </div>

      <!-- Invite Users (admin only) -->
      <div v-if="auth.isAdmin" class="card-3d max-w-lg">
        <h2 class="text-sm font-semibold text-text mb-4">Invite Users</h2>
        <p class="text-xs text-text-muted mb-3">
          Generate an invite link. Share it with your team — they'll register with their own email and password.
        </p>
        <form @submit.prevent="createInvite" class="space-y-3">
          <div class="grid grid-cols-2 gap-3">
            <select v-model="inviteRole" class="input text-xs">
              <option value="admin">Admin</option>
              <option value="member">Member</option>
              <option value="guest">Guest (read-only)</option>
            </select>
            <input v-model.number="inviteMaxUses" type="number" class="input text-xs" placeholder="Max uses (0 = unlimited)" min="0" />
          </div>
          <button type="submit" class="btn-primary">Generate Invite Link</button>
        </form>
        <div v-if="inviteCode" class="mt-3 bg-bg-dark rounded-lg p-3 font-mono text-xs text-text break-all">
          {{ inviteCode }}
        </div>
        <p class="text-xs text-text-muted mt-2">Send this code to the user. They go to /login → "Register" and enter it.</p>
      </div>

      <!-- Telegram Link -->
      <div class="card-3d max-w-lg">
        <h2 class="text-sm font-semibold text-text mb-4">Link Telegram</h2>
        <p class="text-xs text-text-muted mb-3">Link your Telegram account to receive alerts in DMs</p>
        <div class="flex gap-2">
          <input v-model="telegramUserId" class="input flex-1" placeholder="Your Telegram User ID" />
          <button @click="linkTelegram" class="btn-primary" :disabled="!telegramUserId">Link</button>
        </div>
        <div v-if="telegramLinked" class="text-xs text-success mt-2">Telegram linked</div>
      </div>

      <!-- 2FA -->
      <div class="card-3d max-w-lg">
        <h2 class="text-sm font-semibold text-text mb-4">Two-Factor Authentication</h2>
        <p class="text-xs text-text-muted mb-3">Add an extra layer of security via email code</p>
        <button v-if="!auth.user?.twoFactorEnabled" @click="enable2FA" class="btn-primary">Enable 2FA</button>
        <button v-else @click="disable2FA" class="btn-danger">Disable 2FA</button>
      </div>

      <!-- Change Password -->
      <div class="card-3d max-w-lg">
        <h2 class="text-sm font-semibold text-text mb-4">Change Password</h2>
        <form @submit.prevent="changePassword" class="space-y-3">
          <input v-model="passwords.current" type="password" class="input" placeholder="Current password" required />
          <input v-model="passwords.new" type="password" class="input" placeholder="New password (min 8 chars)" required minlength="8" />
          <div v-if="pwError" class="text-xs text-error bg-error/10 rounded-lg px-3 py-2">{{ pwError }}</div>
          <div v-if="pwSuccess" class="text-xs text-success bg-success/10 rounded-lg px-3 py-2">{{ pwSuccess }}</div>
          <button type="submit" class="btn-primary">Change Password</button>
        </form>
      </div>
    </div>
  </NuxtLayout>
</template>

<script setup lang="ts">
definePageMeta({ middleware: 'auth' });
const config = useRuntimeConfig();
const auth = useAuthStore();

const telegramUserId = ref('');
const telegramLinked = ref(false);
const passwords = ref({ current: '', new: '' });
const pwError = ref('');
const pwSuccess = ref('');

// Telegram Bot Token (superadmin)
const telegramToken = ref('');
const saving = ref(false);
const savedMsg = ref('');

// Invite
const inviteRole = ref('member');
const inviteMaxUses = ref(0);
const inviteCode = ref('');

const saveTelegramToken = async () => {
  saving.value = true;
  const res = await fetch(`${config.public.apiUrl}/api/settings/telegram_bot_token`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
    body: JSON.stringify({ value: telegramToken.value }),
  });
  if (res.ok) { savedMsg.value = 'Token saved'; setTimeout(() => savedMsg.value = '', 3000); }
  saving.value = false;
};

const createInvite = async () => {
  const res = await fetch(`${config.public.apiUrl}/auth/invite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
    body: JSON.stringify({ role: inviteRole.value, maxUses: inviteMaxUses.value }),
  });
  if (res.ok) {
    const data = await res.json();
    inviteCode.value = `${window.location.origin}/login?invite=${data.inviteCode}`;
  }
};

const linkTelegram = async () => {
  const res = await fetch(`${config.public.apiUrl}/auth/link-telegram`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
    body: JSON.stringify({ telegramUserId: telegramUserId.value }),
  });
  if (res.ok) telegramLinked.value = true;
};

const enable2FA = async () => {
  await fetch(`${config.public.apiUrl}/auth/2fa/enable`, { method: 'POST', headers: { Authorization: `Bearer ${auth.token}` } });
  await auth.fetchUser();
};

const disable2FA = async () => {
  await fetch(`${config.public.apiUrl}/auth/2fa/disable`, { method: 'POST', headers: { Authorization: `Bearer ${auth.token}` } });
  await auth.fetchUser();
};

const changePassword = async () => {
  pwError.value = ''; pwSuccess.value = '';
  const res = await fetch(`${config.public.apiUrl}/auth/change-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
    body: JSON.stringify(passwords.value),
  });
  if (res.ok) { pwSuccess.value = 'Password changed'; passwords.value = { current: '', new: '' }; }
  else pwError.value = (await res.json()).error || 'Failed';
};

onMounted(async () => {
  // Load existing Telegram token
  try {
    const res = await fetch(`${config.public.apiUrl}/api/settings/telegram_bot_token`);
    if (res.ok) {
      const data = await res.json();
      if (data.value) telegramToken.value = data.value;
    }
  } catch {}
});
</script>
