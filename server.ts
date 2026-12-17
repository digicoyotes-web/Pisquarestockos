import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { UserRole, WorkspaceState } from './src/domain/types.ts';
import {
  USER_PASSWORD_MAX_AGE_MS,
  computePasswordExpiresAt,
  evaluatePasswordStatus,
  normalizeUsername,
  validatePasswordStrength,
  validateUsername,
  type AccountType,
  type AuthAccountSummary,
} from './src/domain/authPolicy.ts';

interface StoredAuthAccount {
  id: string;
  username: string;
  name: string;
  email: string;
  accountType: AccountType;
  role: UserRole;
  branchId: string;
  active: boolean;
  passwordSalt: string;
  passwordHash: string;
  passwordUpdatedAt: string;
  forcePasswordChange: boolean;
  createdAt: string;
}

interface AuthStoreData {
  owner: StoredAuthAccount | null;
  users: StoredAuthAccount[];
}

type SessionScope = 'full' | 'password_change';

interface SessionRecord {
  jti: string;
  accountId: string;
  accountType: AccountType;
  scope: SessionScope;
  exp: number;
}

interface AuthedRequest extends Request {
  authSession?: SessionRecord;
  authAccount?: AuthAccountSummary;
}

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), '.data');
const AUTH_STORE_PATH = path.resolve(DATA_DIR, 'auth-store.json');
const WORKSPACE_STORE_PATH = path.resolve(DATA_DIR, 'workspace-store.json');
const SESSION_SECRET =
  process.env.AUTH_SESSION_SECRET && process.env.AUTH_SESSION_SECRET.trim().length >= 16
    ? process.env.AUTH_SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours max session token lifetime
const ALLOWED_USER_ROLES = new Set<UserRole>([
  'MAIN_BRANCH_MANAGER',
  'SUB_BRANCH_MANAGER',
  'BRANCH_STOREKEEPER',
  'AUDITOR',
]);

// In-memory active session registry, fallback stores, & failed-login rate limiter
const activeSessions = new Map<string, SessionRecord>();
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
let memoryAuthStore: AuthStoreData | null = null;
let memoryWorkspaceStore: WorkspaceState | null = null;

function ensureDataDir(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
  } catch {
    // Fallback to memory store if container filesystem is read-only
  }
}

function hashPassword(password: string, existingSalt?: string): { salt: string; hash: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyScryptPassword(password: string, salt: string, storedHashHex: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const stored = Buffer.from(storedHashHex, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function verifyPlainConstantTime(candidate: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function getEnvOwnerConfig(): { username: string; password: string } | null {
  const password = (process.env.OWNER_PASSWORD ?? '').trim();
  if (!password) return null;
  const rawUsername = (process.env.OWNER_USERNAME ?? '').trim() || 'owner';
  return {
    username: normalizeUsername(rawUsername),
    password,
  };
}

function readAuthStore(): AuthStoreData {
  ensureDataDir();
  try {
    if (fs.existsSync(AUTH_STORE_PATH)) {
      const raw = fs.readFileSync(AUTH_STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AuthStoreData>;
      const data: AuthStoreData = {
        owner: parsed.owner ?? null,
        users: Array.isArray(parsed.users) ? parsed.users : [],
      };
      memoryAuthStore = data;
      return data;
    }
  } catch {
    // Fall back to in-memory copy if file read fails
  }
  return memoryAuthStore ?? { owner: null, users: [] };
}

function writeAuthStore(data: AuthStoreData): void {
  memoryAuthStore = data;
  ensureDataDir();
  try {
    const tmpPath = `${AUTH_STORE_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmpPath, AUTH_STORE_PATH);
  } catch {
    // Keep serving from memoryAuthStore if disk write is blocked
  }
}

function readWorkspaceStore(): WorkspaceState | null {
  ensureDataDir();
  try {
    if (fs.existsSync(WORKSPACE_STORE_PATH)) {
      const raw = fs.readFileSync(WORKSPACE_STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as WorkspaceState;
      memoryWorkspaceStore = parsed;
      return parsed;
    }
  } catch {
    // Fall back to in-memory copy if file read fails
  }
  return memoryWorkspaceStore;
}

function writeWorkspaceStore(state: WorkspaceState): void {
  memoryWorkspaceStore = state;
  ensureDataDir();
  try {
    const tmpPath = `${WORKSPACE_STORE_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(tmpPath, WORKSPACE_STORE_PATH);
  } catch {
    // Keep serving from memoryWorkspaceStore if disk write is blocked
  }
}

function toSummary(acc: StoredAuthAccount): AuthAccountSummary {
  return {
    id: acc.id,
    username: acc.username,
    name: acc.name,
    email: acc.email,
    accountType: acc.accountType,
    role: acc.role,
    branchId: acc.branchId,
    active: acc.active,
    passwordUpdatedAt: acc.passwordUpdatedAt,
    passwordExpiresAt: computePasswordExpiresAt(acc.accountType, acc.passwordUpdatedAt),
    forcePasswordChange: acc.accountType === 'OWNER' ? false : acc.forcePasswordChange,
    createdAt: acc.createdAt,
  };
}

function buildEnvOwnerSummary(username: string): AuthAccountSummary {
  const nowIso = new Date().toISOString();
  const emailLocal = username.replace(/[^a-z0-9._-]/g, '.') || 'owner';
  return {
    id: 'owner-primary',
    username,
    name: 'Workspace Owner',
    email: `${emailLocal}@pisquare-ops.in`,
    accountType: 'OWNER',
    role: 'SUPER_ADMIN',
    branchId: 'ALL',
    active: true,
    passwordUpdatedAt: nowIso,
    passwordExpiresAt: null,
    forcePasswordChange: false,
    createdAt: nowIso,
  };
}

function getActiveOwnerSummary(store: AuthStoreData): AuthAccountSummary | null {
  if (store.owner) {
    return toSummary(store.owner);
  }
  const envOwner = getEnvOwnerConfig();
  return envOwner ? buildEnvOwnerSummary(envOwner.username) : null;
}

function verifyActiveOwnerCredentials(
  store: AuthStoreData,
  candidateUsername: string,
  candidatePassword: string,
): { matchedUsername: boolean; valid: boolean; summary: AuthAccountSummary | null } {
  if (store.owner) {
    const matchedUsername = candidateUsername === store.owner.username;
    if (!matchedUsername) {
      return { matchedUsername: false, valid: false, summary: null };
    }
    const valid = verifyScryptPassword(
      candidatePassword,
      store.owner.passwordSalt,
      store.owner.passwordHash,
    );
    return { matchedUsername: true, valid, summary: valid ? toSummary(store.owner) : null };
  }
  const envOwner = getEnvOwnerConfig();
  if (!envOwner) {
    return { matchedUsername: false, valid: false, summary: null };
  }
  const matchedUsername = candidateUsername === envOwner.username;
  if (!matchedUsername) {
    return { matchedUsername: false, valid: false, summary: null };
  }
  const valid = verifyPlainConstantTime(candidatePassword, envOwner.password);
  return {
    matchedUsername: true,
    valid,
    summary: valid ? buildEnvOwnerSummary(envOwner.username) : null,
  };
}

function resolveAccountSummary(accountId: string): AuthAccountSummary | null {
  const store = readAuthStore();
  if (store.owner && store.owner.id === accountId) {
    return toSummary(store.owner);
  }
  const envOwner = getEnvOwnerConfig();
  if (!store.owner && envOwner && accountId === 'owner-primary') {
    return buildEnvOwnerSummary(envOwner.username);
  }
  const user = store.users.find((u) => u.id === accountId);
  return user ? toSummary(user) : null;
}

function issueSessionToken(
  accountId: string,
  accountType: AccountType,
  scope: SessionScope,
): string {
  const jti = crypto.randomBytes(24).toString('hex');
  const exp = Date.now() + (scope === 'password_change' ? 15 * 60 * 1000 : SESSION_TTL_MS);
  const record: SessionRecord = { jti, accountId, accountType, scope, exp };
  activeSessions.set(jti, record);

  const payload = Buffer.from(JSON.stringify({ jti, exp }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): SessionRecord | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      jti?: string;
      exp?: number;
    };
    if (!decoded.jti || typeof decoded.exp !== 'number' || decoded.exp < Date.now()) {
      if (decoded.jti) activeSessions.delete(decoded.jti);
      return null;
    }
    const record = activeSessions.get(decoded.jti);
    if (!record || record.exp < Date.now()) {
      activeSessions.delete(decoded.jti);
      return null;
    }
    return record;
  } catch {
    return null;
  }
}

function revokeSessionsForAccount(accountId: string): void {
  for (const [jti, sess] of activeSessions.entries()) {
    if (sess.accountId === accountId) {
      activeSessions.delete(jti);
    }
  }
}

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

function isLoginRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    return false;
  }
  return entry.count >= 25;
}

function recordFailedLogin(ip: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 5 * 60 * 1000 });
    return;
  }
  entry.count += 1;
}

function clearLoginAttempts(ip: string): void {
  loginAttempts.delete(ip);
}

function requireAuth(allowPasswordChangeScope = false) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const session = verifySessionToken(token);
    if (!session) {
      res.status(401).json({ error: 'Session is invalid or has expired. Please sign in again.' });
      return;
    }
    const account = resolveAccountSummary(session.accountId);
    if (!account || !account.active) {
      activeSessions.delete(session.jti);
      res.status(401).json({ error: 'Account is unavailable or suspended.' });
      return;
    }

    if (!allowPasswordChangeScope) {
      if (session.scope !== 'full') {
        res.status(403).json({
          code: 'PASSWORD_EXPIRED',
          error: 'You must change your password before accessing the workspace.',
        });
        return;
      }
      // Re-verify 1-day user password expiry on every protected request
      const pwStatus = evaluatePasswordStatus(account);
      if (pwStatus.mustChange) {
        res.status(403).json({
          code: 'PASSWORD_EXPIRED',
          error: 'Your 24-hour user password has expired. Please update your password to continue.',
        });
        return;
      }
    }

    req.authSession = session;
    req.authAccount = account;
    next();
  };
}

function requireOwner(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.authAccount || req.authAccount.accountType !== 'OWNER') {
    res.status(403).json({ error: 'Only the Workspace Owner can manage login accounts.' });
    return;
  }
  next();
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));
  app.use('/api/auth', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.get('/favicon.ico', (_req: Request, res: Response) => {
    res.status(204).end();
  });

  // 1. Auth Status — tells login screen active policy & staff account count
  app.get('/api/auth/status', (_req: Request, res: Response) => {
    const envOwner = getEnvOwnerConfig();
    const store = readAuthStore();
    const ownerConfigured = Boolean(envOwner || store.owner);
    res.json({
      ownerConfigured,
      envOwnerManaged: Boolean(envOwner),
      userCount: store.users.length,
      userPasswordMaxAgeHours: USER_PASSWORD_MAX_AGE_MS / (60 * 60 * 1000),
    });
  });

  // 2. Unified Login for Owner (permanent password) and Users (1-day password rotation)
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const ip = req.ip || 'local';
    if (isLoginRateLimited(ip)) {
      res.status(429).json({ error: 'Too many failed login attempts. Please wait a few minutes.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const rawUsername = typeof body.username === 'string' ? body.username : '';
    const rawPassword = typeof body.password === 'string' ? body.password : '';

    if (!rawUsername.trim() || !rawPassword) {
      res.status(400).json({ error: 'Enter both username and password.' });
      return;
    }

    const username = normalizeUsername(rawUsername);
    const store = readAuthStore();

    // Check permanent Owner first (custom store.owner overrides initial env bootstrap when set)
    const ownerCheck = verifyActiveOwnerCredentials(store, username, rawPassword);
    if (ownerCheck.matchedUsername) {
      if (!ownerCheck.valid || !ownerCheck.summary) {
        recordFailedLogin(ip);
        res.status(401).json({ error: 'Invalid username or password.' });
        return;
      }
      clearLoginAttempts(ip);
      const token = issueSessionToken(ownerCheck.summary.id, 'OWNER', 'full');
      res.json({
        token,
        scope: 'full',
        requiresPasswordChange: false,
        user: ownerCheck.summary,
      });
      return;
    }

    // Check standard User accounts (subject to strict 1-day / 24-hour password expiry)
    const userRecord = store.users.find((u) => u.username === username);
    if (!userRecord) {
      recordFailedLogin(ip);
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }
    if (!userRecord.active) {
      res.status(403).json({ error: 'This user account has been suspended by the Owner.' });
      return;
    }
    if (!verifyScryptPassword(rawPassword, userRecord.passwordSalt, userRecord.passwordHash)) {
      recordFailedLogin(ip);
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }

    clearLoginAttempts(ip);
    const summary = toSummary(userRecord);
    const pwStatus = evaluatePasswordStatus(summary);

    if (pwStatus.mustChange) {
      const token = issueSessionToken(userRecord.id, 'USER', 'password_change');
      res.json({
        token,
        scope: 'password_change',
        requiresPasswordChange: true,
        reason: pwStatus.expired ? 'expired' : 'forced',
        user: summary,
      });
      return;
    }

    const token = issueSessionToken(userRecord.id, 'USER', 'full');
    res.json({
      token,
      scope: 'full',
      requiresPasswordChange: false,
      user: summary,
    });
  });

  // 4. Current Session Profile
  app.get('/api/auth/me', requireAuth(true), (req: AuthedRequest, res: Response) => {
    const account = req.authAccount!;
    const session = req.authSession!;
    const pwStatus = evaluatePasswordStatus(account);
    res.json({
      user: account,
      scope: session.scope,
      requiresPasswordChange: pwStatus.mustChange,
      passwordStatus: pwStatus,
    });
  });

  // 5. Logout — revokes current Bearer token server-side
  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (token) {
      const session = verifySessionToken(token);
      if (session) activeSessions.delete(session.jti);
    }
    res.json({ ok: true });
  });

  // 6. Change Password for Users (handles both mandatory 1-day expiry rotation & voluntary changes)
  app.post('/api/auth/change-password', requireAuth(true), (req: AuthedRequest, res: Response) => {
    const account = req.authAccount!;
    const session = req.authSession!;

    if (account.accountType === 'OWNER') {
      res.status(403).json({
        error:
          'Owner credentials are permanent and managed via environment configuration or initial setup.',
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!currentPassword || !newPassword) {
      res.status(400).json({ error: 'Both current password and new password are required.' });
      return;
    }

    const pwErr = validatePasswordStrength(newPassword);
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }
    if (currentPassword === newPassword) {
      res.status(400).json({ error: 'New password must be different from your current password.' });
      return;
    }

    const store = readAuthStore();
    const idx = store.users.findIndex((u) => u.id === account.id);
    if (idx === -1) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    const target = store.users[idx];
    if (!verifyScryptPassword(currentPassword, target.passwordSalt, target.passwordHash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const { salt, hash } = hashPassword(newPassword);
    const nowIso = new Date().toISOString();
    store.users[idx] = {
      ...target,
      passwordSalt: salt,
      passwordHash: hash,
      passwordUpdatedAt: nowIso,
      forcePasswordChange: false,
    };
    writeAuthStore(store);

    // Revoke previous token and issue a fresh full-access session valid for the new 24h cycle
    activeSessions.delete(session.jti);
    const updatedSummary = toSummary(store.users[idx]);
    const newToken = issueSessionToken(updatedSummary.id, 'USER', 'full');

    res.json({
      token: newToken,
      scope: 'full',
      requiresPasswordChange: false,
      user: updatedSummary,
    });
  });

  // 6b. Update Permanent Owner Username & Password (verifies current Owner password or Owner Bearer token)
  app.post('/api/auth/owner-credentials', (req: Request, res: Response) => {
    const ip = req.ip || 'local';
    if (isLoginRateLimited(ip)) {
      res.status(429).json({ error: 'Too many failed attempts. Please wait a few minutes.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const rawCurrentUsername =
      typeof body.currentUsername === 'string' ? body.currentUsername : '';
    const currentPassword =
      typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const rawNewUsername = typeof body.newUsername === 'string' ? body.newUsername : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    const store = readAuthStore();
    const activeOwner = getActiveOwnerSummary(store);
    if (!activeOwner) {
      res.status(400).json({ error: 'Owner account is not configured on this server.' });
      return;
    }

    // Allow authenticated Owner session OR explicit currentUsername + currentPassword verification
    const token = extractBearer(req);
    const session = token ? verifySessionToken(token) : null;
    const isOwnerSession = Boolean(session && session.accountType === 'OWNER' && session.scope === 'full');
    const candidateUsername = isOwnerSession
      ? activeOwner.username
      : normalizeUsername(rawCurrentUsername);

    if (!candidateUsername || !currentPassword) {
      res.status(400).json({ error: 'Enter your current Owner username and password.' });
      return;
    }

    const ownerCheck = verifyActiveOwnerCredentials(store, candidateUsername, currentPassword);
    if (!ownerCheck.matchedUsername || !ownerCheck.valid) {
      recordFailedLogin(ip);
      res.status(401).json({ error: 'Current Owner username or password is incorrect.' });
      return;
    }

    const nextUsername = rawNewUsername.trim()
      ? normalizeUsername(rawNewUsername)
      : activeOwner.username;
    if (rawNewUsername.trim()) {
      const userErr = validateUsername(nextUsername);
      if (userErr) {
        res.status(400).json({ error: userErr });
        return;
      }
    }

    if (store.users.some((u) => u.username === nextUsername)) {
      res.status(409).json({ error: `Username "${nextUsername}" belongs to a staff user account.` });
      return;
    }

    const pwErr = validatePasswordStrength(newPassword);
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }

    clearLoginAttempts(ip);
    const { salt, hash } = hashPassword(newPassword);
    const nowIso = new Date().toISOString();
    const emailLocal = nextUsername.replace(/[^a-z0-9._-]/g, '.') || 'owner';

    const updatedOwner: StoredAuthAccount = {
      id: store.owner?.id ?? 'owner-primary',
      username: nextUsername,
      name: store.owner?.name ?? 'Workspace Owner',
      email: `${emailLocal}@pisquare-ops.in`,
      accountType: 'OWNER',
      role: 'SUPER_ADMIN',
      branchId: 'ALL',
      active: true,
      passwordSalt: salt,
      passwordHash: hash,
      passwordUpdatedAt: nowIso,
      forcePasswordChange: false,
      createdAt: store.owner?.createdAt ?? nowIso,
    };

    store.owner = updatedOwner;
    writeAuthStore(store);
    revokeSessionsForAccount(updatedOwner.id);

    const summary = toSummary(updatedOwner);
    const newToken = issueSessionToken(summary.id, 'OWNER', 'full');

    res.json({
      token: newToken,
      scope: 'full',
      requiresPasswordChange: false,
      user: summary,
    });
  });

  // 6c. Direct Staff User 24-Hour Password Update from Sign-In Screen
  app.post('/api/auth/rotate-credentials', (req: Request, res: Response) => {
    const ip = req.ip || 'local';
    if (isLoginRateLimited(ip)) {
      res.status(429).json({ error: 'Too many failed attempts. Please wait a few minutes.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const rawUsername = typeof body.username === 'string' ? body.username : '';
    const currentPassword =
      typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!rawUsername.trim() || !currentPassword || !newPassword) {
      res.status(400).json({ error: 'Enter username, current password, and new password.' });
      return;
    }

    const pwErr = validatePasswordStrength(newPassword);
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }
    if (currentPassword === newPassword) {
      res.status(400).json({ error: 'New password must be different from your current password.' });
      return;
    }

    const username = normalizeUsername(rawUsername);
    const store = readAuthStore();
    const idx = store.users.findIndex((u) => u.username === username);
    if (idx === -1) {
      recordFailedLogin(ip);
      res.status(401).json({ error: 'Invalid staff username or current password.' });
      return;
    }

    const target = store.users[idx];
    if (!target.active) {
      res.status(403).json({ error: 'This user account has been suspended by the Owner.' });
      return;
    }
    if (!verifyScryptPassword(currentPassword, target.passwordSalt, target.passwordHash)) {
      recordFailedLogin(ip);
      res.status(401).json({ error: 'Invalid staff username or current password.' });
      return;
    }

    clearLoginAttempts(ip);
    const { salt, hash } = hashPassword(newPassword);
    store.users[idx] = {
      ...target,
      passwordSalt: salt,
      passwordHash: hash,
      passwordUpdatedAt: new Date().toISOString(),
      forcePasswordChange: false,
    };
    writeAuthStore(store);
    revokeSessionsForAccount(target.id);

    const updatedSummary = toSummary(store.users[idx]);
    const token = issueSessionToken(updatedSummary.id, 'USER', 'full');

    res.json({
      token,
      scope: 'full',
      requiresPasswordChange: false,
      user: updatedSummary,
    });
  });

  // 7. Owner User Account Directory (Owner-only)
  app.get('/api/auth/users', requireAuth(), requireOwner, (_req: AuthedRequest, res: Response) => {
    const store = readAuthStore();
    const ownerSummary = getActiveOwnerSummary(store);

    res.json({
      owner: ownerSummary,
      users: store.users.map(toSummary),
    });
  });

  // 8. Owner Creates a Standard User Login Account (1-day password rotation applies automatically)
  app.post('/api/auth/users', requireAuth(), requireOwner, (req: AuthedRequest, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const rawUsername = typeof body.username === 'string' ? body.username : '';
    const rawName = typeof body.name === 'string' ? body.name.trim() : '';
    const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const rawPassword = typeof body.password === 'string' ? body.password : '';
    const rawRole = typeof body.role === 'string' ? (body.role as UserRole) : 'SUB_BRANCH_MANAGER';
    const rawBranchId = typeof body.branchId === 'string' ? body.branchId.trim() : 'br-west';
    const forceOnFirstLogin = Boolean(body.forcePasswordChange);

    const userErr = validateUsername(rawUsername);
    if (userErr) {
      res.status(400).json({ error: userErr });
      return;
    }
    if (rawName.length < 2 || rawName.length > 80) {
      res.status(400).json({ error: 'Full name must be between 2 and 80 characters.' });
      return;
    }
    const pwErr = validatePasswordStrength(rawPassword);
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }
    if (!ALLOWED_USER_ROLES.has(rawRole)) {
      res.status(400).json({ error: 'Invalid role selected for user account.' });
      return;
    }

    const username = normalizeUsername(rawUsername);
    const store = readAuthStore();
    const ownerUsername = getActiveOwnerSummary(store)?.username;

    if (username === ownerUsername || store.users.some((u) => u.username === username)) {
      res.status(409).json({ error: `Username "${username}" is already in use.` });
      return;
    }

    const assignedBranch =
      rawRole === 'AUDITOR'
        ? 'ALL'
        : rawRole === 'MAIN_BRANCH_MANAGER'
        ? 'br-main'
        : rawBranchId || 'br-west';

    const { salt, hash } = hashPassword(rawPassword);
    const nowIso = new Date().toISOString();
    const newAccount: StoredAuthAccount = {
      id: `usr-${crypto.randomBytes(6).toString('hex')}`,
      username,
      name: rawName,
      email: rawEmail || `${username}@pisquare-ops.in`,
      accountType: 'USER',
      role: rawRole,
      branchId: assignedBranch,
      active: true,
      passwordSalt: salt,
      passwordHash: hash,
      passwordUpdatedAt: nowIso,
      forcePasswordChange: forceOnFirstLogin,
      createdAt: nowIso,
    };

    store.users.push(newAccount);
    writeAuthStore(store);

    res.status(201).json({ user: toSummary(newAccount) });
  });

  // 9. Owner Resets a User's Password (fresh temporary password)
  app.post(
    '/api/auth/users/:id/reset-password',
    requireAuth(),
    requireOwner,
    (req: AuthedRequest, res: Response) => {
      const id = String(req.params.id || '');
      const body = req.body as Record<string, unknown>;
      const newPassword = typeof body.password === 'string' ? body.password : '';
      const forceOnNextLogin = body.forcePasswordChange !== false;

      const pwErr = validatePasswordStrength(newPassword);
      if (pwErr) {
        res.status(400).json({ error: pwErr });
        return;
      }

      const store = readAuthStore();
      const idx = store.users.findIndex((u) => u.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'User account not found.' });
        return;
      }

      const { salt, hash } = hashPassword(newPassword);
      store.users[idx] = {
        ...store.users[idx],
        passwordSalt: salt,
        passwordHash: hash,
        passwordUpdatedAt: new Date().toISOString(),
        forcePasswordChange: forceOnNextLogin,
      };
      writeAuthStore(store);
      revokeSessionsForAccount(id);

      res.json({ user: toSummary(store.users[idx]) });
    },
  );

  // 10. Owner Immediately Expires a User's 1-Day Password Window
  app.post(
    '/api/auth/users/:id/expire-password',
    requireAuth(),
    requireOwner,
    (req: AuthedRequest, res: Response) => {
      const id = String(req.params.id || '');
      const store = readAuthStore();
      const idx = store.users.findIndex((u) => u.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'User account not found.' });
        return;
      }

      // Set passwordUpdatedAt to 25 hours ago so 1-day expiry triggers immediately
      const expiredIso = new Date(Date.now() - (USER_PASSWORD_MAX_AGE_MS + 60 * 60 * 1000)).toISOString();
      store.users[idx] = {
        ...store.users[idx],
        passwordUpdatedAt: expiredIso,
        forcePasswordChange: true,
      };
      writeAuthStore(store);
      revokeSessionsForAccount(id);

      res.json({ user: toSummary(store.users[idx]) });
    },
  );

  // 11. Owner Toggles Active Status / Updates User Metadata
  app.patch(
    '/api/auth/users/:id',
    requireAuth(),
    requireOwner,
    (req: AuthedRequest, res: Response) => {
      const id = String(req.params.id || '');
      const body = req.body as Record<string, unknown>;
      const store = readAuthStore();
      const idx = store.users.findIndex((u) => u.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'User account not found.' });
        return;
      }

      const current = store.users[idx];
      const nextActive = typeof body.active === 'boolean' ? body.active : current.active;
      store.users[idx] = {
        ...current,
        active: nextActive,
      };
      writeAuthStore(store);
      if (!nextActive) {
        revokeSessionsForAccount(id);
      }
      res.json({ user: toSummary(store.users[idx]) });
    },
  );

  // 12. Owner Deletes a User Login Account
  app.delete(
    '/api/auth/users/:id',
    requireAuth(),
    requireOwner,
    (req: AuthedRequest, res: Response) => {
      const id = String(req.params.id || '');
      const store = readAuthStore();
      const nextUsers = store.users.filter((u) => u.id !== id);
      if (nextUsers.length === store.users.length) {
        res.status(404).json({ error: 'User account not found.' });
        return;
      }
      store.users = nextUsers;
      writeAuthStore(store);
      revokeSessionsForAccount(id);
      res.json({ ok: true });
    },
  );

  // 13. Server-Side Workspace Persistence (Replaces Firestore!)
  app.get('/api/workspace', requireAuth(), (_req: AuthedRequest, res: Response) => {
    const state = readWorkspaceStore();
    res.json({ workspace: state });
  });

  app.put('/api/workspace', requireAuth(), (req: AuthedRequest, res: Response) => {
    const body = req.body as { workspace?: WorkspaceState };
    if (
      !body ||
      !body.workspace ||
      !Array.isArray(body.workspace.branches) ||
      !Array.isArray(body.workspace.products)
    ) {
      res.status(400).json({ error: 'Invalid workspace payload.' });
      return;
    }
    writeWorkspaceStore(body.workspace);
    res.json({ ok: true, savedAt: new Date().toISOString() });
  });

  // Explicit JSON 404 for unknown /api/* paths instead of falling through to Vite/SPA
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Consistent JSON error handler for API routes (e.g., malformed JSON payloads)
  app.use(
    '/api',
    (err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
      const status = typeof err.status === 'number' ? err.status : 500;
      res.status(status).json({
        error: status === 400 ? 'Invalid request payload.' : 'An unexpected server error occurred.',
      });
    },
  );

  // Frontend Vite Dev Middleware or Static Production Serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StockOS server listening on http://localhost:${PORT}`);
  });
}

void startServer();
