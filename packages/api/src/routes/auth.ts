import { Elysia, t } from 'elysia';
import { eq, and, desc, count, sql } from 'drizzle-orm';
import { db, schema } from '../db';
import {
  hashPassword,
  verifyPassword,
  createSession,
  revokeSession,
  generateTwoFactorCode,
  sendTwoFactorCode,
  checkLoginRateLimit,
} from '../services/auth';
import { requireAuth } from '../middleware/auth';

const { users, sessions, organizations, inviteLinks } = schema;

export const authRoutes = new Elysia({ prefix: '/auth' })
  // ── Login ──
  .post('/login', async ({ body, set }) => {
    const { email, password } = body;

    // Rate limit check
    const rateOk = await checkLoginRateLimit(email);
    if (!rateOk) {
      set.status = 429;
      return { error: 'Too many login attempts. Try again in 5 minutes.' };
    }

    const [user] = await db.select().from(users).where(eq(users.email, email.toLowerCase())).limit(1);
    if (!user) {
      set.status = 401;
      return { error: 'Invalid email or password' };
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      set.status = 401;
      return { error: 'Invalid email or password' };
    }

    // 2FA check
    if (user.twoFactorEnabled) {
      const code = generateTwoFactorCode();
      await db.update(users)
        .set({
          twoFactorCode: code,
          twoFactorExpiresAt: new Date(Date.now() + 5 * 60 * 1000),
        })
        .where(eq(users.id, user.id));

      await sendTwoFactorCode(user.email, code);

      return { require2FA: true, email: user.email };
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
  }, {
    body: t.Object({
      email: t.String({ format: 'email' }),
      password: t.String({ minLength: 6 }),
    }),
  })

  // ── 2FA Verify ──
  .post('/2fa/verify', async ({ body, set }) => {
    const { email, code } = body;
    const [user] = await db.select().from(users).where(eq(users.email, email.toLowerCase())).limit(1);
    if (!user || !user.twoFactorCode || !user.twoFactorExpiresAt) {
      set.status = 400;
      return { error: 'No 2FA pending' };
    }

    if (new Date() > user.twoFactorExpiresAt) {
      set.status = 400;
      return { error: 'Code expired' };
    }

    if (user.twoFactorCode !== code) {
      set.status = 400;
      return { error: 'Invalid code' };
    }

    // Clear 2FA code
    await db.update(users)
      .set({ twoFactorCode: null, twoFactorExpiresAt: null })
      .where(eq(users.id, user.id));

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
  }, {
    body: t.Object({
      email: t.String({ format: 'email' }),
      code: t.String({ minLength: 6, maxLength: 6 }),
    }),
  })

  // ── Logout ──
  .post('/logout', async ({ request, headers, set }) => {
    const authHeader = headers['authorization'];
    if (authHeader?.startsWith('Bearer ')) {
      await revokeSession(authHeader.slice(7));
    }
    return { ok: true };
  })

  // ── Me (get current user) ──
  .get('/me', async ({ request, headers, set }) => {
    const authHeader = headers['authorization'];
    if (!authHeader?.startsWith('Bearer ')) {
      set.status = 401;
      return { error: 'Unauthorized' };
    }
    const user = await requireAuth(request.headers);
    if ('error' in user) {
      set.status = 401;
      return user;
    }
    const [fullUser] = await db.select({
      id: users.id,
      email: users.email,
      role: users.role,
      organizationId: users.organizationId,
      twoFactorEnabled: users.twoFactorEnabled,
      telegramUserId: users.telegramUserId,
      mustChangePassword: users.mustChangePassword,
    }).from(users).where(eq(users.id, user.user.id)).limit(1);

    return fullUser;
  })

  // ── Change Password ──
  .post('/change-password', async ({ request, headers, body, set }) => {
    const auth = await requireAuth(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const [user] = await db.select().from(users).where(eq(users.id, auth.user.id)).limit(1);
    if (!user) { set.status = 404; return { error: 'User not found' }; }

    const valid = await verifyPassword(body.currentPassword, user.passwordHash);
    if (!valid) { set.status = 400; return { error: 'Current password is incorrect' }; }

    await db.update(users)
      .set({
        passwordHash: await hashPassword(body.newPassword),
        mustChangePassword: false,
      })
      .where(eq(users.id, user.id));

    return { ok: true };
  }, {
    body: t.Object({
      currentPassword: t.String(),
      newPassword: t.String({ minLength: 8 }),
    }),
  })

  // ── Enable 2FA ──
  .post('/2fa/enable', async ({ request, headers, set }) => {
    const auth = await requireAuth(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    await db.update(users)
      .set({ twoFactorEnabled: true })
      .where(eq(users.id, auth.user.id));

    return { ok: true };
  })

  // ── Disable 2FA ──
  .post('/2fa/disable', async ({ request, headers, set }) => {
    const auth = await requireAuth(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    await db.update(users)
      .set({ twoFactorEnabled: false })
      .where(eq(users.id, auth.user.id));

    return { ok: true };
  })

  // ── Create Invite Link (admin only) ──
  .post('/invite', async ({ request, headers, body, set }) => {
    const auth = await requireAuth(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }
    if (auth.user.role !== 'superadmin' && auth.user.role !== 'admin') {
      set.status = 403;
      return { error: 'Admin access required' };
    }

    const code = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    await db.insert(inviteLinks).values({
      organizationId: auth.user.organizationId,
      code,
      role: body.role || 'member',
      maxUses: body.maxUses || 0,
      expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
      createdBy: auth.user.id,
    });

    return { inviteCode: code };
  }, {
    body: t.Object({
      role: t.Optional(t.Union([t.Literal('admin'), t.Literal('member'), t.Literal('guest')])),
      maxUses: t.Optional(t.Number()),
      expiresAt: t.Optional(t.String()),
    }),
  })

  // ── Register via Invite ──
  .post('/register', async ({ body, set }) => {
    const { email, password, inviteCode } = body;

    // Validate invite
    const [invite] = await db.select().from(inviteLinks).where(eq(inviteLinks.code, inviteCode)).limit(1);
    if (!invite) { set.status = 400; return { error: 'Invalid invite code' }; }
    if (invite.expiresAt && new Date(invite.expiresAt) < new Date()) {
      set.status = 400;
      return { error: 'Invite expired' };
    }
    if (invite.maxUses > 0 && invite.useCount >= invite.maxUses) {
      set.status = 400;
      return { error: 'Invite link used up' };
    }

    // Check duplicate email
    const existing = await db.select().from(users).where(eq(users.email, email.toLowerCase())).limit(1);
    if (existing.length > 0) {
      set.status = 400;
      return { error: 'Email already registered' };
    }

    const passwordHash = await hashPassword(password);
    await db.insert(users).values({
      email: email.toLowerCase(),
      passwordHash,
      role: invite.role,
      organizationId: invite.organizationId,
    });

    // Increment invite use count
    await db.update(inviteLinks)
      .set({ useCount: invite.useCount + 1 })
      .where(eq(inviteLinks.id, invite.id));

    return { ok: true };
  }, {
    body: t.Object({
      email: t.String({ format: 'email' }),
      password: t.String({ minLength: 8 }),
      inviteCode: t.String(),
    }),
  })

  // ── Link Telegram ──
  .post('/link-telegram', async ({ request, headers, body, set }) => {
    const auth = await requireAuth(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    await db.update(users)
      .set({ telegramUserId: body.telegramUserId })
      .where(eq(users.id, auth.user.id));

    return { ok: true };
  }, {
    body: t.Object({
      telegramUserId: t.String(),
    }),
  });
