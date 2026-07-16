import { randomBytes, createHash } from 'node:crypto';
import { chmod } from 'node:fs/promises';
import { eq, and } from 'drizzle-orm';
import { db, schema } from '../db';
import { getRedis } from '../db/redis';

const { users, sessions } = schema;

function envFlag(name: string, defaultValue: boolean): boolean {
  const value = process.env[name];
  if (value === undefined || value === '') return defaultValue;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

export async function writeInitialPasswordFile(email: string, password: string, source: string): Promise<string> {
  const passwordFile = process.env.INITIAL_PASSWORD_FILE || '/data/initial_admin_password.txt';
  await Bun.write(passwordFile, `Email: ${email}\nPassword: ${password}\nSource: ${source}\n`);
  await chmod(passwordFile, 0o600);
  return passwordFile;
}

export async function bootstrapSuperadmin(): Promise<void> {
  const email = process.env.SUPERADMIN_EMAIL || 'admin@huyentry.local';
  const configuredPassword = process.env.SUPERADMIN_PASSWORD?.trim();
  const mustChangePassword = envFlag('SUPERADMIN_MUST_CHANGE_PASSWORD', configuredPassword ? false : true);

  const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (existing.length > 0) {
    const syncConfiguredPassword = Boolean(configuredPassword) && envFlag('SUPERADMIN_SYNC_PASSWORD', false);
    if (syncConfiguredPassword && configuredPassword) {
      const passwordFile = await writeInitialPasswordFile(email, configuredPassword, 'SUPERADMIN_PASSWORD');
      const passwordHash = await Bun.password.hash(configuredPassword, { algorithm: 'bcrypt' });
      await db.update(users)
        .set({
          passwordHash,
          mustChangePassword,
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing[0].id));
      console.log(`[auth] Superadmin password synchronized for ${email}; credentials stored in ${passwordFile}`);
      return;
    }

    console.log('[auth] Superadmin already exists, skipping bootstrap');
    return;
  }

  const password = configuredPassword || randomBytes(24).toString('base64url').slice(0, 32);
  const passwordHash = await Bun.password.hash(password, { algorithm: 'bcrypt' });

  // Get or create default organization
  let [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.slug, 'default')).limit(1);
  if (!org) {
    [org] = await db.insert(schema.organizations)
      .values({ name: 'Default', slug: 'default' })
      .returning();
  }

  if (!org) {
    console.error('[auth] Failed to create default organization');
    return;
  }

  const passwordFile = await writeInitialPasswordFile(
    email,
    password,
    configuredPassword ? 'SUPERADMIN_PASSWORD' : 'generated',
  );

  await db.insert(users).values({
    email,
    passwordHash,
    role: 'superadmin',
    organizationId: org.id,
    mustChangePassword,
  });

  console.log('══════════════════════════════════════════════');
  console.log('  HUYENTRY.IO — INITIAL SUPERADMIN CREATED');
  console.log('══════════════════════════════════════════════');
  console.log(`  Email:    ${email}`);
  console.log(`  Credentials file: ${passwordFile}`);
  console.log('══════════════════════════════════════════════');
  if (configuredPassword) {
    console.log('  Password source: SUPERADMIN_PASSWORD');
  } else {
    console.log('  Password source: generated and stored only in the credentials file');
  }
  if (mustChangePassword) {
    console.log('  ⚠️  You will be forced to change it on first login.');
  }
  console.log('══════════════════════════════════════════════');
}

export async function hashPassword(password: string): Promise<string> {
  return Bun.password.hash(password);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return Bun.password.verify(password, hash);
}

export function generateToken(): string {
  return randomBytes(48).toString('base64url');
}

export async function createSession(userId: string): Promise<string> {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

  await db.insert(sessions).values({
    userId,
    token,
    expiresAt,
  });

  return token;
}

export async function validateSession(token: string): Promise<typeof users.$inferSelect | null> {
  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.token, token))
    .limit(1);

  if (!session) return null;
  if (new Date(session.expiresAt) < new Date()) {
    await db.delete(sessions).where(eq(sessions.id, session.id));
    return null;
  }

  const [user] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
  return user || null;
}

export async function revokeSession(token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.token, token));
}

export function generateTwoFactorCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

export async function sendTwoFactorCode(email: string, code: string): Promise<void> {
  // In production: send via email service (Resend/SES/etc.)
  // For now: log to console
  console.log(`[2FA] Code for ${email}: ${code}`);
}

// Rate limiting for login attempts
export async function checkLoginRateLimit(email: string): Promise<boolean> {
  const r = getRedis();
  const key = `login_attempts:${email}`;
  const attempts = await r.incr(key);
  if (attempts === 1) {
    await r.expire(key, 300); // 5 min window
  }
  return attempts <= 5; // Max 5 attempts per 5 min
}
