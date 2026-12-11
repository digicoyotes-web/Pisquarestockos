import type { WorkspaceState } from '../domain/types';

const STORAGE_KEY = 'pisquare_stockos_workspace_v1';

export function isValidWorkspaceState(value: unknown): value is WorkspaceState {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<WorkspaceState>;
  return (
    Array.isArray(candidate.branches) &&
    candidate.branches.length > 0 &&
    Array.isArray(candidate.products) &&
    Array.isArray(candidate.users) &&
    Array.isArray(candidate.stockBalances) &&
    Array.isArray(candidate.orders) &&
    Array.isArray(candidate.ledgerEntries) &&
    Array.isArray(candidate.returns) &&
    Array.isArray(candidate.auditLogs) &&
    Array.isArray(candidate.notifications)
  );
}

export function loadLocalWorkspace(): WorkspaceState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidWorkspaceState(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveLocalWorkspace(state: WorkspaceState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in private browsing
  }
}
