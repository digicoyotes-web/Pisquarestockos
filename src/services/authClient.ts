import type { AuthAccountSummary, PasswordStatus } from '../domain/authPolicy';
import type { UserRole, WorkspaceState } from '../domain/types';

export interface AuthStatusResponse {
  ownerConfigured: boolean;
  envOwnerManaged: boolean;
  userCount: number;
  userPasswordMaxAgeHours: number;
}

export interface AuthSessionResponse {
  token: string;
  scope: 'full' | 'password_change';
  requiresPasswordChange: boolean;
  reason?: 'expired' | 'forced';
  user: AuthAccountSummary;
}

export interface AuthMeResponse {
  user: AuthAccountSummary;
  scope: 'full' | 'password_change';
  requiresPasswordChange: boolean;
  passwordStatus: PasswordStatus;
}

export interface AuthUsersResponse {
  owner: AuthAccountSummary | null;
  users: AuthAccountSummary[];
}

export class ApiAuthError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiAuthError';
    this.status = status;
    this.code = code;
  }
}

async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const doFetch = () =>
    fetch(url, {
      ...options,
      credentials: 'same-origin',
      headers: {
        ...headers,
        ...(options.headers as Record<string, string> | undefined),
      },
    });

  let res = await doFetch();
  if (res.status === 404 || res.status === 502 || res.status === 503) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    res = await doFetch();
  }

  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const data = isJson
    ? ((await res.json().catch(() => ({}))) as { error?: string; code?: string })
    : {};

  if (!res.ok) {
    const target = res.url || url;
    const fallbackMessage =
      res.status === 404
        ? `Backend route not found (404) at ${target}. Make sure you are on the Development preview URL and reload the page.`
        : `Request failed (${res.status})`;
    throw new ApiAuthError(data.error || fallbackMessage, res.status, data.code);
  }

  if (!isJson) {
    throw new ApiAuthError(
      'Preview session expired or returned HTML instead of API JSON. Please reload the page and try again.',
      502,
    );
  }
  return data as T;
}

export function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return apiRequest<AuthStatusResponse>('/api/auth/status');
}

export function loginWithCredentials(payload: {
  username: string;
  password: string;
}): Promise<AuthSessionResponse> {
  return apiRequest<AuthSessionResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function logoutSession(token: string | null): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, token);
}

export function changeUserPassword(
  token: string,
  payload: { currentPassword: string; newPassword: string },
): Promise<AuthSessionResponse> {
  return apiRequest<AuthSessionResponse>(
    '/api/auth/change-password',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token,
  );
}

export function updateOwnerCredentials(
  payload: {
    currentUsername?: string;
    currentPassword: string;
    newUsername: string;
    newPassword: string;
  },
  token?: string | null,
): Promise<AuthSessionResponse> {
  return apiRequest<AuthSessionResponse>(
    '/api/auth/owner-credentials',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token,
  );
}

export function rotateUserCredentials(payload: {
  username: string;
  currentPassword: string;
  newPassword: string;
}): Promise<AuthSessionResponse> {
  return apiRequest<AuthSessionResponse>('/api/auth/rotate-credentials', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchAuthUsers(token: string): Promise<AuthUsersResponse> {
  return apiRequest<AuthUsersResponse>('/api/auth/users', { method: 'GET' }, token);
}

export function createLoginUser(
  token: string,
  payload: {
    name: string;
    username: string;
    email: string;
    role: UserRole;
    branchId: string;
    password: string;
    forcePasswordChange?: boolean;
  },
): Promise<{ user: AuthAccountSummary }> {
  return apiRequest<{ user: AuthAccountSummary }>(
    '/api/auth/users',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token,
  );
}

export function resetLoginUserPassword(
  token: string,
  userId: string,
  password: string,
  forcePasswordChange = true,
): Promise<{ user: AuthAccountSummary }> {
  return apiRequest<{ user: AuthAccountSummary }>(
    `/api/auth/users/${encodeURIComponent(userId)}/reset-password`,
    {
      method: 'POST',
      body: JSON.stringify({ password, forcePasswordChange }),
    },
    token,
  );
}

export function expireLoginUserPassword(
  token: string,
  userId: string,
): Promise<{ user: AuthAccountSummary }> {
  return apiRequest<{ user: AuthAccountSummary }>(
    `/api/auth/users/${encodeURIComponent(userId)}/expire-password`,
    { method: 'POST' },
    token,
  );
}

export function toggleLoginUserActive(
  token: string,
  userId: string,
  active: boolean,
): Promise<{ user: AuthAccountSummary }> {
  return apiRequest<{ user: AuthAccountSummary }>(
    `/api/auth/users/${encodeURIComponent(userId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ active }),
    },
    token,
  );
}

export function deleteLoginUser(token: string, userId: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(
    `/api/auth/users/${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
    token,
  );
}

export function fetchServerWorkspace(token: string): Promise<{ workspace: WorkspaceState | null }> {
  return apiRequest<{ workspace: WorkspaceState | null }>(
    '/api/workspace',
    { method: 'GET' },
    token,
  );
}

export function saveServerWorkspace(
  token: string,
  workspace: WorkspaceState,
): Promise<{ ok: boolean; savedAt: string }> {
  return apiRequest<{ ok: boolean; savedAt: string }>(
    '/api/workspace',
    {
      method: 'PUT',
      body: JSON.stringify({ workspace }),
    },
    token,
  );
}
