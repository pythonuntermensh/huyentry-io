import { Elysia, t } from 'elysia';
import { eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { createSession, hashPassword } from '../services/auth';

const { users } = schema;

// OIDC can point to the bundled Keycloak or any external OpenID Connect provider.
// PUBLIC is sent to the browser. INTERNAL is used by the API container for token/userinfo calls.
const OIDC_PROVIDER_NAME = process.env.OIDC_PROVIDER_NAME || 'Keycloak';
const OIDC_ISSUER_PUBLIC = process.env.OIDC_ISSUER_PUBLIC || process.env.OIDC_ISSUER || 'http://localhost:8082/realms/huyentry';
const OIDC_ISSUER_INTERNAL = process.env.OIDC_ISSUER_INTERNAL || process.env.OIDC_ISSUER || OIDC_ISSUER_PUBLIC;
const OIDC_CLIENT_ID = process.env.OIDC_CLIENT_ID || 'huyentry-web';
const OIDC_TOKEN_ENDPOINT = process.env.OIDC_TOKEN_ENDPOINT;
const OIDC_USERINFO_ENDPOINT = process.env.OIDC_USERINFO_ENDPOINT;

async function getOidcConfig() {
  const res = await fetch(`${OIDC_ISSUER_INTERNAL}/.well-known/openid-configuration`);
  if (!res.ok) throw new Error('OIDC discovery failed');
  const config = await res.json() as {
    token_endpoint: string;
    userinfo_endpoint: string;
    authorization_endpoint: string;
  };

  return {
    token_endpoint: OIDC_TOKEN_ENDPOINT || config.token_endpoint,
    userinfo_endpoint: OIDC_USERINFO_ENDPOINT || config.userinfo_endpoint,
    authorization_endpoint: config.authorization_endpoint,
  };
}

export const oidcRoutes = new Elysia({ prefix: '/auth/oidc' })
  // Get OIDC config for frontend (issuer, client_id)
  .get('/config', () => ({
    providerName: OIDC_PROVIDER_NAME,
    issuer: OIDC_ISSUER_PUBLIC,
    clientId: OIDC_CLIENT_ID,
  }))

  // Exchange OIDC authorization code for Huyentry JWT
  .post('/callback', async ({ body, set }) => {
    const { code, redirect_uri } = body;

    try {
      const config = await getOidcConfig();

      // Exchange code for tokens
      const tokenRes = await fetch(config.token_endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri,
          client_id: OIDC_CLIENT_ID,
        }),
      });
      if (!tokenRes.ok) {
        set.status = 401;
        return { error: 'Token exchange failed' };
      }

      const tokens = await tokenRes.json() as { access_token: string; id_token: string };

      // Get user info
      const userInfoRes = await fetch(config.userinfo_endpoint, {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (!userInfoRes.ok) {
        set.status = 401;
        return { error: 'UserInfo failed' };
      }

      const userInfo = await userInfoRes.json() as {
        sub: string; email: string; preferred_username: string;
      };

      const email = userInfo.email || userInfo.preferred_username;
      if (!email) {
        set.status = 400;
        return { error: 'No email in OIDC profile' };
      }

      // Find or create local user
      let [user] = await db.select().from(users).where(eq(users.email, email.toLowerCase())).limit(1);

      if (!user) {
        // Create user — auto-assign to default org
        const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.slug, 'default')).limit(1);
        if (!org) {
          set.status = 400;
          return { error: 'No default organization. Contact admin.' };
        }

        // Generate random password for OIDC users (they don't use it)
        const randomPw = await hashPassword(crypto.randomUUID());
        const [newUser] = await db.insert(users).values({
          email: email.toLowerCase(),
          passwordHash: randomPw,
          role: 'member',
          organizationId: org.id,
        }).returning();
        user = newUser;
      }

      const token = await createSession(user.id);
      return {
        token,
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
          mustChangePassword: user.mustChangePassword,
        },
      };
    } catch (err) {
      console.error('[oidc] Error:', err);
      set.status = 500;
      return { error: 'OIDC authentication failed' };
    }
  }, {
    body: t.Object({
      code: t.String(),
      redirect_uri: t.String(),
    }),
  });
