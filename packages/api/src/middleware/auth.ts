import { and, eq } from 'drizzle-orm';
import { db, schema } from '../db';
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

export async function requireProjectApiKey(
  headers: Headers,
  projectId: string,
  requiredScope: string,
): Promise<{ projectId: string } | { error: string; status: number }> {
  const authHeader = headers.get('authorization') || headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer hk_')) return { error: 'Unauthorized', status: 401 };

  const rawKey = authHeader.slice(7);
  const candidates = await db.select().from(schema.apiKeys).where(and(
    eq(schema.apiKeys.projectId, projectId),
    eq(schema.apiKeys.keyPrefix, rawKey.slice(0, 11)),
  ));

  for (const candidate of candidates) {
    if (!await Bun.password.verify(rawKey, candidate.keyHash)) continue;
    const rawScopes = candidate.scopes;
    let scopes: unknown[] = [];
    try {
      scopes = Array.isArray(rawScopes)
        ? rawScopes
        : typeof rawScopes === 'string' ? JSON.parse(rawScopes) : [];
    } catch {
      return { error: 'Invalid API key', status: 401 };
    }
    if (!scopes.includes(requiredScope)) return { error: 'Insufficient API key scope', status: 403 };
    await db.update(schema.apiKeys).set({ lastUsedAt: new Date() }).where(eq(schema.apiKeys.id, candidate.id));
    return { projectId };
  }

  return { error: 'Invalid API key', status: 401 };
}
