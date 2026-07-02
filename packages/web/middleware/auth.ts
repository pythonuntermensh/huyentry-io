export default defineNuxtRouteMiddleware((to) => {
  const { token } = useAuthStore();
  // Skip auth check on login page
  if (to.path === '/login') return;
  // Check for saved token
  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem('huyentry_token');
    if (!saved && !token) {
      return navigateTo('/login');
    }
  }
});
