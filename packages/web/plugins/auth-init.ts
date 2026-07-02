// Plugin: initialize auth token before any page renders
// This prevents 401 errors on page refresh (SSR hydration)
export default defineNuxtPlugin(async () => {
  if (process.client) {
    const auth = useAuthStore();
    const saved = localStorage.getItem('huyentry_token');
    if (saved) {
      auth.token = saved;
      try {
        await auth.fetchUser();
      } catch {
        // Token invalid — will be caught by middleware
      }
    }
  }
});
