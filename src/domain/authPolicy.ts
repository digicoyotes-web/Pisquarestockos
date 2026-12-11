import type { UserRole } from './types';

export type AccountType = 'OWNER' | 'USER';

export const USER_PASSWORD_MAX_AGE_MS = 24 * 60 * 60 * 1000; // Strictly 1 day (24 hours)

export interface AuthAccountSummary {
  id: string;
  username: string;
  name: string;
  email: string;
  accountType: AccountType;
  role: UserRole;
  branchId: string;
  active: boolean;
  passwordUpdatedAt: string;
  passwordExpiresAt: string | null; // null = permanent (Owner)
  forcePasswordChange: boolean;
  createdAt: string;
}

export interface PasswordStatus {
  permanent: boolean;
  expired: boolean;
  mustChange: boolean;
  remainingMs: number | null;
  expiresAt: string | null;
  label: string;
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateUsername(raw: string): string | null {
  const clean = normalizeUsername(raw);
  if (clean.length < 3 || clean.length > 64) {
    return 'Username must be between 3 and 64 characters.';
  }
  if (!/^[a-z0-9._@-]+$/.test(clean)) {
    return 'Username may only contain letters, numbers, dots, underscores, @, or hyphens.';
  }
  return null;
}

export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must include at least one letter and one number.';
  }
  return null;
}

export function computePasswordExpiresAt(
  accountType: AccountType,
  passwordUpdatedAtIso: string,
): string | null {
  if (accountType === 'OWNER') {
    return null; // Owner password is permanent and never expires
  }
  const updatedMs = Date.parse(passwordUpdatedAtIso);
  if (!Number.isFinite(updatedMs)) {
    return new Date(0).toISOString();
  }
  return new Date(updatedMs + USER_PASSWORD_MAX_AGE_MS).toISOString();
}

export function evaluatePasswordStatus(
  account: Pick<AuthAccountSummary, 'accountType' | 'passwordUpdatedAt' | 'forcePasswordChange'>,
  nowMs: number = Date.now(),
): PasswordStatus {
  if (account.accountType === 'OWNER') {
    return {
      permanent: true,
      expired: false,
      mustChange: false,
      remainingMs: null,
      expiresAt: null,
      label: 'Permanent password',
    };
  }

  const updatedMs = Date.parse(account.passwordUpdatedAt);
  const expiresMs = Number.isFinite(updatedMs) ? updatedMs + USER_PASSWORD_MAX_AGE_MS : 0;
  const remainingMs = Math.max(0, expiresMs - nowMs);
  const expired = nowMs >= expiresMs;
  const mustChange = expired || Boolean(account.forcePasswordChange);

  let label = 'Change required';
  if (!mustChange) {
    const totalMinutes = Math.ceil(remainingMs / 60000);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    label = hours > 0 ? `Expires in ${hours}h ${minutes}m` : `Expires in ${minutes}m`;
  } else if (expired) {
    label = 'Expired (1-day limit reached)';
  } else {
    label = 'Reset required on next login';
  }

  return {
    permanent: false,
    expired,
    mustChange,
    remainingMs,
    expiresAt: new Date(expiresMs).toISOString(),
    label,
  };
}

export function validatePasswordRotation(
  currentPassword: string,
  newPassword: string,
  confirmPassword: string,
): string | null {
  const strengthErr = validatePasswordStrength(newPassword);
  if (strengthErr) return strengthErr;
  if (newPassword !== confirmPassword) {
    return 'New password and confirmation do not match.';
  }
  if (currentPassword === newPassword) {
    return 'New password must be different from your previous password.';
  }
  return null;
}

// CSPRNG high-entropy 24-hour password generator (excludes ambiguous 0/O/1/I/l chars)
export function generateSecurePassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const all = upper + lower + digits;

  const pick = (charset: string) => {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    return charset[buf[0] % charset.length];
  };

  // Guarantee uppercase, lowercase, and digit mix in readable 4-4-4 grouped format
  const chars = [
    pick(upper),
    pick(lower),
    pick(digits),
    pick(all),
    pick(lower),
    pick(upper),
    pick(digits),
    pick(all),
    pick(upper),
    pick(digits),
    pick(lower),
    pick(all),
  ];

  // Fisher-Yates shuffle using crypto RNG
  const rand = new Uint32Array(chars.length);
  globalThis.crypto.getRandomValues(rand);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = rand[i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return `${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}`;
}

export function suggestUsernameFromName(fullName: string): string {
  const clean = fullName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .join('.');
  return clean.slice(0, 32);
}

