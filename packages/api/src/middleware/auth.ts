import { validateSession } from '../services/auth';

export interface AuthUser {
  id: string;
  email: string;
  role: string;
  organizationId: string;
}

export interface AuthResult {
  user: AuthUser;
}

export async function requireAuth(headers: Headers): Promise<AuthResult | { error: string; status: number }> {
  const authHeader = headers.get('authorization') || headers.get('Authorization');

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { error: 'Unauthorized', status: 401 };
  }

  const token = authHeader.slice(7);
  const user = await validateSession(token);

  if (!user) {
    return { error: 'Invalid or expired session', status: 401 };
  }

  return {
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      organizationId: user.organizationId,
    },
  };
}

export async function requireAdmin(headers: Headers): Promise<AuthResult | { error: string; status: number }> {
  const auth = await requireAuth(headers);
  if ('error' in auth) return auth;
  if (auth.user.role !== 'superadmin' && auth.user.role !== 'admin') {
    return { error: 'Admin access required', status: 403 };
  }
  return auth;
}

export async function requireSuperadmin(headers: Headers): Promise<AuthResult | { error: string; status: number }> {
  const auth = await requireAuth(headers);
  if ('error' in auth) return auth;
  if (auth.user.role !== 'superadmin') {
    return { error: 'Superadmin access required', status: 403 };
  }
  return auth;
}
