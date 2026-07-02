import { defineStore } from 'pinia';

interface User {
  id: string;
  email: string;
  role: string;
  mustChangePassword: boolean;
  organizationId: string;
}

interface AuthState {
  token: string | null;
  user: User | null;
  loading: boolean;
}

export const useAuthStore = defineStore('auth', {
  state: (): AuthState => ({
    token: null,
    user: null,
    loading: false,
  }),

  getters: {
    isAuthenticated: (state) => !!state.token && !!state.user,
    isAdmin: (state) => state.user?.role === 'admin' || state.user?.role === 'superadmin',
    isSuperadmin: (state) => state.user?.role === 'superadmin',
  },

  actions: {
    async login(email: string, password: string) {
      const config = useRuntimeConfig();
      const res = await fetch(`${config.public.apiUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) throw new Error((await res.json()).error || 'Login failed');
      const data = await res.json();
      if (data.require2FA) return { require2FA: true, email: data.email };
      this.token = data.token;
      this.user = data.user;
      localStorage.setItem('huyentry_token', data.token);
      return { require2FA: false };
    },

    async verify2FA(email: string, code: string) {
      const config = useRuntimeConfig();
      const res = await fetch(`${config.public.apiUrl}/auth/2fa/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code }),
      });
      if (!res.ok) throw new Error((await res.json()).error || '2FA failed');
      const data = await res.json();
      this.token = data.token;
      this.user = data.user;
      localStorage.setItem('huyentry_token', data.token);
    },

    async logout() {
      const config = useRuntimeConfig();
      if (this.token) {
        await fetch(`${config.public.apiUrl}/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.token}` },
        }).catch(() => {});
      }
      this.token = null;
      this.user = null;
      localStorage.removeItem('huyentry_token');
      navigateTo('/login');
    },

    async fetchUser() {
      const saved = localStorage.getItem('huyentry_token');
      if (!saved) return;
      this.token = saved;
      const config = useRuntimeConfig();
      try {
        const res = await fetch(`${config.public.apiUrl}/auth/me`, {
          headers: { Authorization: `Bearer ${saved}` },
        });
        if (!res.ok) throw new Error('Invalid session');
        this.user = await res.json();
      } catch {
        this.token = null;
        this.user = null;
        localStorage.removeItem('huyentry_token');
      }
    },
  },
});
